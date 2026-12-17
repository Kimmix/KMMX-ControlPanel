import { batch, computed, signal } from '@preact/signals';
import type { Device, DeviceEvent, DeviceWrite } from '../device/types';
import { buzz } from '../utils/haptics';
import { connectionStatus, DISCONNECTED, type ConnectionState } from './connection';
import { DISPLAY_DEFAULTS, EXPRESSION_DEFAULTS, EYES, FAN_DEFAULT, MOUTHS, ORIENTATION_SAMPLE, type ExpressionPart } from './defaults';
import { addLog, addStep, PAIRING_IDLE, stageFor } from './pairing';
import type { EyeName, MouthName } from '../assets/face-art';

// Shared session state and the actions that change it. Views read the signals and call the actions;
// only this module talks to the Device. Nothing here is persisted: it all resets on launch.

/** Display frame rate samples kept (30 s at 4 per second). */
export const FPS_HISTORY = 120;

export interface Notice {
  id: number;
  message: string;
}

export type Session = ReturnType<typeof createSession>;

export function createSession(device: Device) {
  const connection = signal<ConnectionState>(DISCONNECTED);
  const pairing = signal(PAIRING_IDLE);
  const expression = signal(EXPRESSION_DEFAULTS);
  const lipEnabled = signal(true);
  const slots = signal(false);
  const reels = signal('777');
  const display = signal(DISPLAY_DEFAULTS);
  const fan = signal(FAN_DEFAULT);
  const orientation = signal(ORIENTATION_SAMPLE);
  const fps = signal<number[]>([]);
  const lipMeter = signal<{ level: number; columns: number[] } | null>(null);
  const notice = signal<Notice | null>(null);
  /** Demo "Fail next change" is armed. */
  const failNext = signal(false);
  let noticeId = 0;
  let pairingStarted = false;

  const status = computed(() => connectionStatus(connection.value));
  const pairingStage = computed(() => stageFor(pairing.value.percent));

  const patch = (next: Partial<ConnectionState>) => { connection.value = { ...connection.value, ...next }; };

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
      case 'connected':
        patch({ connecting: false, connected: true, paired: true, loading: true, busy: false, writeError: false });
        buzz('success');
        break;
      case 'settings-read':
        patch({ loading: false });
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
    }
  }
  const unsubscribe = device.subscribe(onEvent);

  /** Every change to a device setting is a write. Disconnected or still reading: the change stays local. */
  function write(change: DeviceWrite): boolean {
    const c = connection.peek();
    if (!c.connected || c.loading) return false;
    patch({ busy: true, writeError: false });
    device.write(change);
    return true;
  }

  return {
    deviceName: device.name,
    capabilities: device.capabilities,
    connection, status, pairing, pairingStage,
    expression, lipEnabled, slots, reels,
    display, fan, orientation, fps, lipMeter, notice, failNext,

    /** Start the simulated pairing run. False when a run is already going. */
    pair(): boolean {
      if (pairingStarted) return false;
      pairingStarted = true;
      device.pair();
      return true;
    },

    /** Choose an eye or mouth from the library; the preview redraws and a connected device gets the write. */
    selectExpression(part: ExpressionPart, name: EyeName | MouthName): boolean {
      if (part === 'mouth' && lipEnabled.peek()) return false;
      const index = part === 'eyes' ? EYES.indexOf(name as EyeName) : MOUTHS.indexOf(name as MouthName);
      if (index < 0) return false;
      batch(() => {
        expression.value = { ...expression.peek(), [part]: name };
        slots.value = false;
      });
      write(part === 'eyes' ? { setting: 'eyeState', value: index } : { setting: 'mouthState', value: index });
      return true;
    },

    setLipSync(on: boolean) {
      lipEnabled.value = on;
      write({ setting: 'lipSync', value: on });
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

    failNextWrite(on: boolean) {
      failNext.value = on;
      device.failNextWrite(on);
    },

    dismissNotice(id: number) {
      if (notice.peek()?.id === id) notice.value = null;
    },

    dispose() {
      unsubscribe();
      device.dispose();
    },
  };
}
