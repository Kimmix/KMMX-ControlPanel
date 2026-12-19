import type { FlatSettings } from '../state/defaults';
import type { LocalSensor } from './localSensors';
import type { RawValues } from './raw';

// The typed boundary between the app and a KMMX controller. The simulator (demo mode) and the Web
// Bluetooth adapter (bluetooth.ts) implement it. Views never talk to a Device: they call actions in
// src/state, which send commands here and fold the events back into state.

/** Firmware features that a controller may lack (docs/REFERENCE.md › Demo controls). */
export interface Capabilities {
  fan: boolean;
  faceSize: boolean;
}

/** Pairing progress values, as the live app's src/core/ble.js reports them. */
export type PairingPercent = 30 | 50 | 65 | 75 | 90 | 100;

/** A setting value as it goes over the wire (colours as #rrggbb, choices by name). */
export type SettingValue = number | string | boolean;

export type ReactionName = 'glitch' | 'blink' | 'hearts';

/** A change the app sends to the controller. Each one is a write in the mockup. */
export type DeviceWrite =
  | { setting: 'eyeState'; value: number }
  | { setting: 'mouthState'; value: number }
  | { setting: 'lipSync'; value: boolean }
  | { setting: 'slots'; value: boolean }
  | { setting: 'spin' }
  | { setting: 'recenter' }
  | { setting: 'reaction'; value: ReactionName }
  /** One or more settings from Settings or a quick tile (a reset sends several at once). */
  | { setting: 'config'; changes: Readonly<Record<string, SettingValue>> };

/** Simulated readings that only stream while the app shows them. */
export type TelemetryStream = 'lip-meter' | 'mic-sample';
export type StreamMode = 'off' | 'still' | 'live';

export type DeviceEvent =
  /** A pairing step started. `at` is milliseconds since pair() was called. */
  | { type: 'pairing-step'; percent: PairingPercent; message: string; at: number }
  /** An extra boot-log line during pairing. */
  | { type: 'pairing-log'; message: string; at: number }
  /** A reconnect started (after connect() or once a restart has finished). */
  | { type: 'connecting' }
  /** The link is up; the app now reads every setting. */
  | { type: 'connected' }
  /**
   * Every setting has been read; controls unlock. A real controller reports what it read: these replace
   * the panel's values (eye and mouth as library indices). The simulator reports nothing (mockup defaults).
   */
  | { type: 'settings-read'; values?: Partial<FlatSettings>; eyeState?: number; mouthState?: number; slots?: boolean }
  /** Pairing stopped before it connected (chooser cancelled, Bluetooth off, link failed). The splash returns to idle. */
  | { type: 'pairing-failed'; message: string; at: number }
  /** A reconnect (connect() or after a restart) failed; the panel stays disconnected. */
  | { type: 'connect-failed'; message: string }
  /** Name, id and firmware commit, once known (real controllers only). */
  | { type: 'info'; name: string; id: string; firmwareCommit: string }
  /** Head orientation in degrees, or null while the sensor has no valid reading. */
  | { type: 'orientation'; sample: { pitch: number; roll: number } | null }
  /** Mouth-shape scores from the controller (AH, EE, OH, OO, TH as 0–100), or null when it reports none. */
  | { type: 'viseme-scores'; scores: number[] | null }
  /** The suit microphone: 'ok', or the controller's read / init fault. */
  | { type: 'mic-status'; status: MicStatus }
  /** A message for the panel's notice (for example outdated firmware). */
  | { type: 'notice'; message: string }
  /** The link is down: the app asked (disconnect, restart) or it dropped (lost). */
  | { type: 'disconnected'; reason: 'disconnect' | 'restart' | 'lost' }
  /** The outcome of the most recent write. */
  | { type: 'write-result'; ok: boolean }
  /** Display frame rate notification (measured fps). */
  | { type: 'fps'; value: number }
  /** Microphone meter for the Lip sync tile: overall level (%) and seven dot-column heights (1–9). */
  | { type: 'lip-meter'; level: number; columns: number[] }
  /**
   * The next microphone reading of the Lip sync page (RMS, 0–10000): the sample run, or the suit's microphone.
   * A real suit also reports the mouth shape it renders (AH, EE, OH, OO, TH as 0–4), or null while the mouth is closed.
   */
  | { type: 'mic-sample'; level: number; shape?: number | null }
  /** Firmware features changed (demo control). */
  | { type: 'capabilities'; capabilities: Capabilities }
  /** Which of this device's own sensors stand in for the suit's (demo control). */
  | { type: 'local-sensors'; sensors: Record<LocalSensor, boolean> };

export type MicStatus = 'ok' | 'read-error' | 'init-error';

export type DeviceListener = (event: DeviceEvent) => void;

export interface Device {
  boopCalibration?: import('./boop').BoopAccess;
  boopTelemetry?: import('./boop').SubscribeBoop;
  /** The simulator: demo controls apply and nothing touches Bluetooth (nor sensors, unless the demo asks for them). */
  readonly demo: boolean;
  readonly name: string;
  /** Web Bluetooth device id; known once paired. */
  readonly id: string;
  readonly firmwareCommit: string;
  readonly capabilities: Capabilities;
  /**
   * The bytes each characteristic last carried on this link (read, notified, or written by the panel), for
   * Device information › Bluetooth details. Empty while disconnected. A fresh snapshot on every access.
   */
  readonly raw: RawValues;
  /** Start pairing. Progress arrives as pairing-step and pairing-log events, then connected. */
  pair(): void;
  /** Reconnect to the paired device: connecting, then connected and settings-read. */
  connect(): void;
  disconnect(): void;
  /** Restart the controller: disconnected now, connecting and connected once it is back. */
  restart(): void;
  /** Send a change. A write-result event follows. */
  write(change: DeviceWrite): void;
  /** Read every setting again (Device information › Refresh values); settings-read follows. */
  refresh(): void;
  /**
   * Readings the app shows: 'live' streams them, 'still' keeps one reading without updates (reduced
   * motion, hidden view), 'off' stops and forgets them. A real controller's readings come from the suit's
   * own microphone (viseme status notifications).
   */
  stream(kind: TelemetryStream, mode: StreamMode): void;
  /** Demo control: make the next write fail once. */
  failNextWrite(on: boolean): void;
  /** Demo control: drop the link as if the suit went out of range. */
  loseConnection(): void;
  /** Demo control: firmware with or without a feature. */
  setCapability(name: keyof Capabilities, on: boolean): void;
  /**
   * Demo control: read head orientation or the microphone from this phone or computer instead of the sample
   * data. Call it from the click that asked: a local-sensors event follows, and a notice if the sensor fails.
   */
  useLocalSensor(kind: LocalSensor, on: boolean): void;
  subscribe(listener: DeviceListener): () => void;
  /** Stop every timer. */
  dispose(): void;
}
