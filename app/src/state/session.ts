import { batch, computed, effect, signal } from '@preact/signals';
import type { EyeName, MouthName } from '../assets/face-art';
import type { LocalSensor } from '../device/localSensors';
import type { Capabilities, Device, DeviceEvent, DeviceWrite, MicStatus, ReactionName, SettingValue } from '../device/types';
import { buzz } from '../utils/haptics';
import { connectionStatus, DISCONNECTED, type ConnectionState } from './connection';
import {
  BRIGHTNESS_STEPS, CATEGORY_OF, EXPRESSION_DEFAULTS, EYES, FAN_STEPS, GESTURES, isRainbow, MOUTHS, ORIENTATION_SAMPLE,
  PALETTE_KEYS, SETTINGS_DEFAULTS, type DeviceSettings, type ExpressionPart, type FlatSettings, type Palette, type SettingKey,
  type Viseme, VISEMES,
} from './defaults';
import { lipStatus, rankVisemes, visemeScores } from './lipSync';
import { addLog, addStep, failPairing, PAIRING_IDLE, stageFor } from './pairing';

// Shared session state and the actions that change it. Views read the signals and call the actions;
// only this module talks to the Device. Nothing here is persisted: it all resets on launch, except the
// noise gate, which starts from the saved microphone sensitivity (options.initial) and reports committed
// changes through options.onCommit so storage can save them.

/** Display frame rate samples kept (30 s at 4 per second). */
export const FPS_HISTORY = 120;
/** Microphone readings kept for the Lip sync page's history (the mockup's sample run length). */
export const MIC_HISTORY = 64;
/** While a slider moves, at most one write per setting this often (the latest value; the release always writes). */
export const LIVE_WRITE_MS = 100;

/** Degrees to one decimal (BLE_INTERFACE.md › Live orientation), without a negative zero. */
const tenth = (angle: number) => Math.round(angle * 10) / 10 || 0;

export interface Orientation {
  pitch: number;
  roll: number;
  /** False while a real controller has no valid reading (the angles are then 0 and shown as "—"). */
  ready: boolean;
}

/** Reactions play on the face for a moment: [face state, at ms]; the last step ends the reaction. */
export const REACTION_STEPS: Record<ReactionName, readonly (readonly [ReactionName | null, number])[]> = {
  glitch: [['glitch', 0], [null, 950]],
  blink: [['blink', 0], [null, 160], ['blink', 320], [null, 480]],
  hearts: [['hearts', 0], [null, 1500]],
};

export interface Notice {
  id: number;
  message: string;
}

/** A playing reaction: which tile fired, what the face shows now, and a counter that restarts the drain bar. */
export interface Reaction {
  name: ReactionName;
  face: ReactionName | null;
  firing: boolean;
  shot: number;
  ms: number;
}

/** Where a write came from, for the Lip sync page's error texts. */
export type WriteSource = 'lip-page' | 'visemes' | null;

export type { FlatSettings };

/** What the app is showing; the simulated readings only stream while someone can see them. */
export interface ViewState {
  face: boolean;
  lipPage: boolean;
  reducedMotion: boolean;
  pageHidden: boolean;
}

export interface SessionOptions {
  /** Saved preferences that start the session instead of the mockup default (only the noise gate). */
  initial?: { gate?: number };
  /** Called with every committed setting change (not live slider or drag values). */
  onCommit?: (changes: Partial<FlatSettings>) => void;
}

export type Session = ReturnType<typeof createSession>;

export function createSession(device: Device & { micSamples?: readonly number[] }, options: SessionOptions = {}) {
  const connection = signal<ConnectionState>(DISCONNECTED);
  const pairing = signal(PAIRING_IDLE);
  const expression = signal(EXPRESSION_DEFAULTS);
  const gate = options.initial?.gate;
  const settings = signal<DeviceSettings>(gate === undefined ? SETTINGS_DEFAULTS : { ...SETTINGS_DEFAULTS, lip: { ...SETTINGS_DEFAULTS.lip, gate } });
  const slots = signal(false);
  const reels = signal('777');
  /** Head orientation as the device reports it (already relative to its last recenter): the mockup's sample for the simulator. */
  const orientationRaw = signal<{ pitch: number; roll: number } | null>(device.demo ? ORIENTATION_SAMPLE : null);
  const orientation = computed((): Orientation => {
    const raw = orientationRaw.value;
    return raw ? { pitch: tenth(raw.pitch), roll: tenth(raw.roll), ready: true } : { pitch: 0, roll: 0, ready: false };
  });
  const fps = signal<number[]>([]);
  const lipMeter = signal<{ level: number; columns: number[] } | null>(null);
  const micSamples = signal<number[]>(device.micSamples ? [...device.micSamples] : Array<number>(MIC_HISTORY).fill(0));
  /** Demo: the sample run starts paused (mockup). A real suit's microphone readings play while the page shows. */
  const micPlaying = signal(!device.demo);
  /** Mouth-shape scores reported by a real controller (0–100), or null. */
  const deviceScores = signal<number[] | null>(null);
  /** The mouth shape a real controller renders (index into VISEMES), or null while the mouth is closed. */
  const deviceShape = signal<number | null>(null);
  const micStatus = signal<MicStatus>('ok');
  /** Counts dropped links, so the Device disconnected dialog opens for each one. */
  const lostCount = signal(0);
  const info = signal({ name: device.name, id: device.id, firmwareCommit: device.firmwareCommit });
  const notice = signal<Notice | null>(null);
  const capabilities = signal<Capabilities>(device.capabilities);
  const reaction = signal<Reaction | null>(null);
  const writeSource = signal<WriteSource>(null);
  const view = signal<ViewState>({ face: true, lipPage: false, reducedMotion: false, pageHidden: false });
  /** Demo "Fail next change" is armed. */
  const failNext = signal(false);
  /** Demo: this device's own motion sensor or microphone stands in for the suit's. */
  const localSensors = signal<Record<LocalSensor, boolean>>({ motion: false, mic: false });
  /** Demo "Offer an update": the panel's own refresh button, independent of any real PWA update. */
  const updateOffered = signal(false);
  let noticeId = 0;
  let pairingStarted = false;
  let lastFanSpeed = SETTINGS_DEFAULTS.cooling.fan;
  /** The saved noise gate (microphone sensitivity): the launch value, then every committed gate. */
  let savedGate = options.initial?.gate;
  let reactionTimers: ReturnType<typeof setTimeout>[] = [];
  const liveWrites = new Map<keyof FlatSettings, { last: number; timer?: ReturnType<typeof setTimeout>; source: WriteSource }>();
  let reactionShot = 0;

  const status = computed(() => connectionStatus(connection.value));
  const pairingStage = computed(() => stageFor(pairing.value.percent));
  /** Every setting in one flat record (keys are unique across categories). */
  const values = computed((): FlatSettings => { const v = settings.value; return { ...v.display, ...v.lip, ...v.motion, ...v.cooling }; });
  const micLevel = computed(() => micSamples.value.at(-1) ?? 0);
  const scores = computed(() => (device.demo ? visemeScores(micLevel.value, settings.value.lip) : deviceScores.value ?? [0, 0, 0, 0, 0]));
  const ranked = computed(() => rankVisemes(scores.value));
  /** The mouth shape showing now (1.0's shape history): the sample run's top score, or the controller's rendered shape. */
  const mouthShape = computed((): Viseme | null => (device.demo ? ranked.value[0] ?? null : VISEMES[deviceShape.value ?? -1] ?? null));
  /** The last failed write came from the Lip sync page. */
  const lipFailed = computed(() => connection.value.writeError && writeSource.value !== null);
  const lipStatusText = computed(() => lipStatus({
    lipFailed: lipFailed.value,
    lipEnabled: settings.value.lip.lipEnabled,
    connected: connection.value.connected,
    mic: micStatus.value,
  }));

  const patch = (next: Partial<ConnectionState>) => { connection.value = { ...connection.peek(), ...next }; };

  function notify(message: string) {
    notice.value = { id: ++noticeId, message };
  }

  function onEvent(event: DeviceEvent) {
    switch (event.type) {
      case 'pairing-step':
        pairing.value = addStep(pairing.value, event.percent, event.message, event.at);
        break;
      case 'pairing-log':
        pairing.value = addLog(pairing.value, event.message, event.at);
        break;
      case 'pairing-failed':
        pairing.value = failPairing(pairing.value, event.message, event.at);
        pairingStarted = false;
        buzz('error');
        break;
      case 'connect-failed':
        batch(() => {
          patch({ connecting: false, restarting: false });
          notify("Couldn't connect: " + event.message);
        });
        buzz('error');
        break;
      case 'info':
        info.value = { name: event.name, id: event.id, firmwareCommit: event.firmwareCommit };
        break;
      case 'orientation':
        orientationRaw.value = event.sample;
        break;
      case 'viseme-scores':
        deviceScores.value = event.scores;
        break;
      case 'mic-status':
        micStatus.value = event.status;
        break;
      case 'notice':
        notify(event.message);
        break;
      case 'connecting':
        patch({ connecting: true, restarting: false });
        break;
      case 'connected':
        patch({ connecting: false, connected: true, paired: true, loading: true, busy: false, writeError: false });
        buzz('success');
        break;
      case 'settings-read':
        batch(() => {
          readSettings(event);
          patch({ loading: false });
        });
        // The suit forgets lip-sync tuning when it reboots: send the saved noise gate back (the plan's "restore saved setting").
        // Not the default: the suit reboots to it anyway, and nothing saved must not overwrite tuning set elsewhere.
        if (event.values?.gate !== undefined && savedGate !== undefined && savedGate !== SETTINGS_DEFAULTS.lip.gate && event.values.gate !== savedGate) {
          apply({ gate: savedGate });
          write({ setting: 'config', changes: { gate: savedGate } });
        }
        break;
      case 'disconnected':
        batch(() => {
          if (event.reason === 'restart') patch({ connected: false, connecting: false, loading: false, restarting: true });
          else if (event.reason === 'lost') patch({ connected: false, connecting: false, loading: false, busy: false, writeError: false });
          else patch({ connected: false, connecting: false, loading: false });
          if (event.reason === 'lost') lostCount.value++;
          deviceScores.value = null;
          deviceShape.value = null;
          micStatus.value = 'ok';
          // The live app's FPS graph drops its history on disconnect.
          fps.value = [];
          lipMeter.value = null;
        });
        if (event.reason === 'lost') buzz('error');
        break;
      case 'write-result':
        if (event.ok) { patch({ busy: false }); break; }
        batch(() => {
          patch({ busy: false, writeError: true });
          failNext.value = false;
          notify("Couldn't update " + device.name + '. Try the change again.');
        });
        buzz('error');
        break;
      case 'fps':
        fps.value = [...fps.value, event.value].slice(-FPS_HISTORY);
        break;
      case 'lip-meter':
        lipMeter.value = { level: event.level, columns: event.columns };
        break;
      case 'mic-sample':
        batch(() => {
          micSamples.value = [...micSamples.value.slice(1), event.level];
          if (event.shape !== undefined) deviceShape.value = event.shape;
        });
        break;
      case 'capabilities':
        capabilities.value = event.capabilities;
        break;
      case 'local-sensors':
        batch(() => {
          // A live microphone plays straight away; the sample run goes back to paused.
          if (event.sensors.mic !== localSensors.peek().mic) micPlaying.value = event.sensors.mic;
          localSensors.value = event.sensors;
        });
        break;
    }
  }
  /** A real controller's read values replace the panel's (live values only; nothing here is saved). */
  function readSettings(event: Extract<DeviceEvent, { type: 'settings-read' }>) {
    if (event.values) apply(event.values);
    const eyes = event.eyeState === undefined ? undefined : EYES[event.eyeState];
    const mouth = event.mouthState === undefined ? undefined : MOUTHS[event.mouthState];
    if (eyes || mouth) expression.value = { eyes: eyes ?? expression.peek().eyes, mouth: mouth ?? expression.peek().mouth };
    if (event.slots !== undefined) slots.value = event.slots;
  }

  const unsubscribe = device.subscribe(onEvent);

  // Simulated readings stream only while they can be seen (the mockup's interval guards).
  const stopLipMeter = effect(() => {
    const { connected } = connection.value;
    const { face, reducedMotion, pageHidden } = view.value;
    const on = connected && settings.value.lip.lipEnabled;
    device.stream('lip-meter', !on ? 'off' : face && !reducedMotion && !pageHidden ? 'live' : 'still');
    if (!on) lipMeter.value = null;
  });
  const stopMic = effect(() => {
    const { lipPage, pageHidden } = view.value;
    const on = micPlaying.value && connection.value.connected && settings.value.lip.lipEnabled && lipPage && !pageHidden;
    device.stream('mic-sample', on ? 'live' : 'off');
  });

  /** Every change to a device setting is a write. Disconnected or still reading: the change stays local. */
  function write(change: DeviceWrite, source: WriteSource = null): boolean {
    const c = connection.peek();
    if (!c.connected || c.loading) return false;
    batch(() => {
      writeSource.value = source;
      patch({ busy: true, writeError: false });
    });
    device.write(change);
    return true;
  }

  /** Apply changes to the right categories; returns what actually changed (with the colour rules). */
  function apply(changes: Partial<FlatSettings>): Partial<FlatSettings> {
    const next: DeviceSettings = { display: { ...settings.peek().display }, lip: { ...settings.peek().lip }, motion: { ...settings.peek().motion }, cooling: { ...settings.peek().cooling } };
    for (const [key, value] of Object.entries(changes)) {
      const category = CATEGORY_OF[key as SettingKey];
      (next[category] as unknown as Record<string, unknown>)[key] = value;
    }
    if (next.cooling.fan > 0) lastFanSpeed = next.cooling.fan;
    settings.value = next;
    return changes;
  }

  /** A committed change: tell the owner (preference saving), then build its write. */
  const config = (changes: Partial<FlatSettings>): DeviceWrite => {
    if (changes.gate !== undefined) savedGate = changes.gate;
    options.onCommit?.(changes);
    return { setting: 'config', changes: changes as Record<string, SettingValue> };
  };

  /** Colour edits: changing led under Gradient while both match moves led2 too; any colour edit ends a rainbow effect. */
  function colorChanges(key: SettingKey, value: string): Partial<FlatSettings> {
    const { effect: fx, led, led2 } = settings.peek().display;
    const changes: Partial<FlatSettings> = { [key]: value };
    if (key === 'led' && fx === 'Gradient' && led === led2) changes.led2 = value;
    if ((key === 'led' || key === 'led2') && isRainbow(fx)) changes.effect = 'Gradient';
    return changes;
  }

  /** Live edit (a colour being picked): local only; commit writes it. */
  function setLocal<K extends keyof FlatSettings>(key: K, value: FlatSettings[K]) {
    apply(typeof value === 'string' && key.match(/^(led|led2|cheekColor|sparkle)$/) ? colorChanges(key, value) : { [key]: value } as Partial<FlatSettings>);
  }

  /** What a write of `key` sends: its value, and both colours plus the effect for a colour (the colour rules). */
  function changesFor(key: keyof FlatSettings): Partial<FlatSettings> {
    const now = values.peek();
    const changes: Partial<FlatSettings> = { [key]: now[key] } as Partial<FlatSettings>;
    if (key === 'led' || key === 'led2') Object.assign(changes, { led: now.led, led2: now.led2, effect: now.effect });
    return changes;
  }

  /** Throttled write while dragging: leading edge now, then the latest value at most every LIVE_WRITE_MS. Not saved. */
  function liveWrite(key: keyof FlatSettings, source: WriteSource) {
    const entry = liveWrites.get(key) ?? { last: -Infinity, source };
    entry.source = source;
    liveWrites.set(key, entry);
    if (entry.timer) return;
    const send = () => {
      entry.timer = undefined;
      entry.last = Date.now();
      write({ setting: 'config', changes: changesFor(key) as Record<string, SettingValue> }, entry.source);
    };
    const wait = entry.last + LIVE_WRITE_MS - Date.now();
    if (wait <= 0) send();
    else entry.timer = setTimeout(send, wait);
  }

  function cancelLiveWrite(key: keyof FlatSettings) {
    clearTimeout(liveWrites.get(key)?.timer);
    liveWrites.delete(key);
  }

  function endReaction() {
    reactionTimers.forEach(clearTimeout);
    reactionTimers = [];
  }

  return {
    /** The simulator (demo mode): demo controls show, and nothing uses Bluetooth or a microphone. */
    demo: device.demo, boopCalibration: device.boopCalibration, boopTelemetry: device.boopTelemetry,
    /** Device name, id and firmware commit. A real suit reports them once paired; reading them in a view subscribes it. */
    get deviceName() { return info.value.name; },
    get deviceId() { return info.value.id; },
    get firmwareCommit() { return info.value.firmwareCommit; },
    /** The bytes each characteristic last carried (Bluetooth details). Not reactive: a snapshot when called. */
    rawValues: () => device.raw,
    lostCount, micStatus,
    connection, status, pairing, pairingStage,
    expression, settings, values, slots, reels, orientation, fps, lipMeter, notice, failNext, updateOffered,
    capabilities, localSensors, reaction, view, writeSource, lipFailed, lipStatusText,
    micSamples, micLevel, micPlaying, scores, ranked, mouthShape,

    /** Start the simulated pairing run. False when a run is already going. */
    pair(): boolean {
      if (pairingStarted) return false;
      pairingStarted = true;
      device.pair();
      return true;
    },
    /** Reconnect buttons (device dialog, link note, lost dialog). */
    connect() {
      const c = connection.peek();
      if (c.connected || c.connecting || c.restarting) return;
      device.connect();
    },
    disconnect() { device.disconnect(); },
    restart() {
      if (connection.peek().restarting) return;
      device.restart();
    },

    /** Choose an eye or mouth from the library; the preview redraws and a connected device gets the write. */
    selectExpression(part: ExpressionPart, name: EyeName | MouthName): boolean {
      if (part === 'mouth' && settings.peek().lip.lipEnabled) return false;
      const index = part === 'eyes' ? EYES.indexOf(name as EyeName) : MOUTHS.indexOf(name as MouthName);
      if (index < 0) return false;
      batch(() => {
        expression.value = { ...expression.peek(), [part]: name };
        slots.value = false;
      });
      write(part === 'eyes' ? { setting: 'eyeState', value: index } : { setting: 'mouthState', value: index });
      return true;
    },

    setLipSync(on: boolean, source: WriteSource = null) {
      apply({ lipEnabled: on });
      write({ setting: 'lipSync', value: on }, source);
    },

    toggleSlots() {
      slots.value = !slots.peek();
      write({ setting: 'slots', value: slots.peek() });
    },
    /** Spin pressed: one write; the rolls themselves are drawn by the preview. */
    spin() {
      write({ setting: 'spin' });
    },
    setReels(value: string) {
      reels.value = value;
    },

    setSetting: setLocal,
    /** A slider or marker moving: shown at once and sent to the device throttled; commit on release saves it. */
    dragSetting<K extends keyof FlatSettings>(key: K, value: FlatSettings[K], source: WriteSource = null) {
      setLocal(key, value);
      liveWrite(key, source);
    },
    /** A finished edit (change event, option click): write the setting's current value. */
    commitSetting(key: keyof FlatSettings, source: WriteSource = null) {
      cancelLiveWrite(key);
      write(config(changesFor(key)), source);
    },
    /** Set and write in one go (options, pills, switches). */
    changeSetting<K extends keyof FlatSettings>(key: K, value: FlatSettings[K], source: WriteSource = null) {
      apply({ [key]: value } as Partial<FlatSettings>);
      write(config({ [key]: value } as Partial<FlatSettings>), source);
    },
    /** A card's reset button: its keys back to the defaults (a write). */
    resetSettings(keys: readonly SettingKey[], source: WriteSource = null) {
      const defaults: FlatSettings = { ...SETTINGS_DEFAULTS.display, ...SETTINGS_DEFAULTS.lip, ...SETTINGS_DEFAULTS.motion, ...SETTINGS_DEFAULTS.cooling };
      const changes = Object.fromEntries(keys.map(key => [key, defaults[key]])) as Partial<FlatSettings>;
      apply(changes);
      write(config(changes), source);
    },
    /** A palette colours the face, so a rainbow effect switches to Gradient. */
    applyPalette(colors: Palette) {
      const changes: Partial<FlatSettings> = Object.fromEntries(PALETTE_KEYS.map(key => [key, colors[key]]));
      if (isRainbow(settings.peek().display.effect)) changes.effect = 'Gradient';
      apply(changes);
      write(config(changes));
    },
    /** Fan power: 0 ↔ the last running speed. */
    toggleFan() {
      const fan = settings.peek().cooling.fan ? 0 : lastFanSpeed;
      apply({ fan });
      write(config({ fan }));
    },

    // Quick tiles.
    /** 35 → 60 → 100 → 0 → 30: the next Cooling preset above the current speed, else off. */
    cycleFan() {
      const fan = FAN_STEPS.find(step => step > settings.peek().cooling.fan) ?? 0;
      apply({ fan });
      write(config({ fan }));
    },
    toggleBoop() {
      const boop = !settings.peek().motion.boop;
      apply({ boop });
      write(config({ boop }));
    },
    /** All gestures on if none are, else all off. */
    toggleGestures() {
      const on = !GESTURES.some(key => settings.peek().motion[key]);
      const changes = Object.fromEntries(GESTURES.map(key => [key, on])) as Partial<FlatSettings>;
      apply(changes);
      write(config(changes));
    },
    cycleBrightness() {
      const displayBrightness = BRIGHTNESS_STEPS.find(step => step > settings.peek().display.displayBrightness) ?? BRIGHTNESS_STEPS[0];
      apply({ displayBrightness });
      write(config({ displayBrightness }));
    },
    /** Glitch, Blink or Hearts: plays on the face, then it goes back. A reaction turns Slots off. */
    fireReaction(name: ReactionName) {
      endReaction();
      const steps = REACTION_STEPS[name];
      const ms = steps.at(-1)?.[1] ?? 0;
      const shot = ++reactionShot;
      batch(() => {
        slots.value = false;
        reaction.value = { name, face: name, firing: true, shot, ms };
      });
      write({ setting: 'reaction', value: name });
      for (const [face, at] of steps) {
        reactionTimers.push(setTimeout(() => {
          const now = reaction.peek();
          if (now?.shot === shot) reaction.value = { ...now, face, firing: at < ms };
        }, at));
      }
    },
    /** Settings › Motion's Trigger glitch: a preview on the suit (a write); the page plays its own demo. */
    previewGlitch() {
      write({ setting: 'reaction', value: 'glitch' });
    },
    /** Head tile and Recenter: the suit makes its current pose level; the panel just shows the readings that follow. */
    recenter() {
      write({ setting: 'recenter' });
    },
    /** Device information › Refresh values: a real controller reads every setting again. */
    refresh() {
      if (connection.peek().connected) device.refresh();
    },

    setMicPlaying(on: boolean) { micPlaying.value = on; },
    setView(next: Partial<ViewState>) {
      const now = view.peek();
      if (Object.entries(next).every(([key, value]) => now[key as keyof ViewState] === value)) return;
      view.value = { ...now, ...next };
    },

    // Demo controls (device dialog › Simulate).
    failNextWrite(on: boolean) {
      failNext.value = on;
      device.failNextWrite(on);
    },
    loseConnection() { device.loseConnection(); },
    setCapability(name: keyof Capabilities, on: boolean) { device.setCapability(name, on); },
    useLocalSensor(kind: LocalSensor, on: boolean) { device.useLocalSensor(kind, on); },
    offerUpdate() { updateOffered.value = true; },

    dismissNotice(id: number) {
      if (notice.peek()?.id === id) notice.value = null;
    },

    dispose() {
      endReaction();
      for (const key of [...liveWrites.keys()]) cancelLiveWrite(key);
      stopLipMeter();
      stopMic();
      unsubscribe();
      device.dispose();
    },
  };
}
