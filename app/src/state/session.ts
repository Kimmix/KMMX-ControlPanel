import { batch, computed, effect, signal } from '@preact/signals';
import type { EyeName, MouthName } from '../assets/face-art';
import type { Capabilities, Device, DeviceEvent, DeviceWrite, ReactionName, SettingValue } from '../device/types';
import { buzz } from '../utils/haptics';
import { connectionStatus, DISCONNECTED, type ConnectionState } from './connection';
import {
  BRIGHTNESS_STEPS, CATEGORY_OF, EXPRESSION_DEFAULTS, EYES, FAN_STEPS, GESTURES, isRainbow, MOUTHS, ORIENTATION_SAMPLE,
  PALETTE_KEYS, SETTINGS_DEFAULTS, type CoolingSettings, type DeviceSettings, type DisplaySettings, type ExpressionPart,
  type LipSettings, type MotionSettings, type Palette, type SettingKey,
} from './defaults';
import { lipStatus, rankVisemes, visemeScores } from './lipSync';
import { addLog, addStep, PAIRING_IDLE, stageFor } from './pairing';

// Shared session state and the actions that change it. Views read the signals and call the actions;
// only this module talks to the Device. Nothing here is persisted: it all resets on launch, except the
// noise gate, which starts from the saved microphone sensitivity (options.initial) and reports committed
// changes through options.onCommit so storage can save them.

/** Display frame rate samples kept (30 s at 4 per second). */
export const FPS_HISTORY = 120;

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

export type FlatSettings = DisplaySettings & LipSettings & MotionSettings & CoolingSettings;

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
  const orientation = signal(ORIENTATION_SAMPLE);
  const fps = signal<number[]>([]);
  const lipMeter = signal<{ level: number; columns: number[] } | null>(null);
  const micSamples = signal<number[]>([...(device.micSamples ?? [])]);
  const micPlaying = signal(false);
  const notice = signal<Notice | null>(null);
  const capabilities = signal<Capabilities>(device.capabilities);
  const reaction = signal<Reaction | null>(null);
  const writeSource = signal<WriteSource>(null);
  const view = signal<ViewState>({ face: true, lipPage: false, reducedMotion: false, pageHidden: false });
  /** Demo "Fail next change" is armed. */
  const failNext = signal(false);
  /** Demo "Offer an update": the panel's own refresh button, independent of any real PWA update. */
  const updateOffered = signal(false);
  let noticeId = 0;
  let pairingStarted = false;
  let lastFanSpeed = SETTINGS_DEFAULTS.cooling.fan;
  let reactionTimers: ReturnType<typeof setTimeout>[] = [];
  let reactionShot = 0;

  const status = computed(() => connectionStatus(connection.value));
  const pairingStage = computed(() => stageFor(pairing.value.percent));
  /** Every setting in one flat record (keys are unique across categories). */
  const values = computed((): FlatSettings => { const v = settings.value; return { ...v.display, ...v.lip, ...v.motion, ...v.cooling }; });
  const micLevel = computed(() => micSamples.value.at(-1) ?? 0);
  const scores = computed(() => visemeScores(micLevel.value, settings.value.lip));
  const ranked = computed(() => rankVisemes(scores.value));
  /** The last failed write came from the Lip sync page. */
  const lipFailed = computed(() => connection.value.writeError && writeSource.value !== null);
  const lipStatusText = computed(() => lipStatus({
    lipFailed: lipFailed.value,
    lipEnabled: settings.value.lip.lipEnabled,
    connected: connection.value.connected,
    gate: settings.value.lip.gate,
    level: micLevel.value,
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
      case 'connecting':
        patch({ connecting: true, restarting: false });
        break;
      case 'connected':
        patch({ connecting: false, connected: true, paired: true, loading: true, busy: false, writeError: false });
        buzz('success');
        break;
      case 'settings-read':
        patch({ loading: false });
        break;
      case 'disconnected':
        batch(() => {
          if (event.reason === 'restart') patch({ connected: false, loading: false, restarting: true });
          else if (event.reason === 'lost') patch({ connected: false, loading: false, busy: false, writeError: false });
          else patch({ connected: false, loading: false });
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
        micSamples.value = [...micSamples.value.slice(1), event.level];
        break;
      case 'capabilities':
        capabilities.value = event.capabilities;
        break;
    }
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

  const current = (): FlatSettings => {
    const s = settings.peek();
    return { ...s.display, ...s.lip, ...s.motion, ...s.cooling };
  };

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

  function endReaction() {
    reactionTimers.forEach(clearTimeout);
    reactionTimers = [];
  }

  return {
    deviceName: device.name,
    deviceId: device.id,
    firmwareCommit: device.firmwareCommit,
    connection, status, pairing, pairingStage,
    expression, settings, values, slots, reels, orientation, fps, lipMeter, notice, failNext, updateOffered,
    capabilities, reaction, view, writeSource, lipFailed, lipStatusText,
    micSamples, micLevel, micPlaying, scores, ranked,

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

    /** Live edit (a slider moving, a colour being picked): local only. Use commit for the write. */
    setSetting<K extends keyof FlatSettings>(key: K, value: FlatSettings[K]) {
      apply(typeof value === 'string' && key.match(/^(led|led2|cheekColor|sparkle)$/) ? colorChanges(key, value) : { [key]: value } as Partial<FlatSettings>);
    },
    /** A finished edit (change event, option click): write the setting's current value. */
    commitSetting(key: keyof FlatSettings, source: WriteSource = null) {
      const now = current();
      const changes: Partial<FlatSettings> = { [key]: now[key] } as Partial<FlatSettings>;
      if (key === 'led' || key === 'led2') Object.assign(changes, { led: now.led, led2: now.led2, effect: now.effect });
      write(config(changes), source);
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
    /** 35 → 70 → 100 → 0 → 70: the next step above the current speed, else off. */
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
    /** Head tile and Recenter: the sample pose zeroes (no write; the controller stores its own centre). */
    recenter() {
      orientation.value = { pitch: 0, roll: 0 };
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
    offerUpdate() { updateOffered.value = true; },

    dismissNotice(id: number) {
      if (notice.peek()?.id === id) notice.value = null;
    },

    dispose() {
      endReaction();
      stopLipMeter();
      stopMic();
      unsubscribe();
      device.dispose();
    },
  };
}
