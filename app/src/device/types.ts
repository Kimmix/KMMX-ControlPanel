// The typed boundary between the app and a KMMX controller. The simulator implements it now;
// a Web Bluetooth adapter can implement the same interface later. Views never talk to a Device:
// they call actions in src/state, which send commands here and fold the events back into state.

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
  /** Every setting has been read; controls unlock. */
  | { type: 'settings-read' }
  /** The link is down: the app asked (disconnect, restart) or it dropped (lost). */
  | { type: 'disconnected'; reason: 'disconnect' | 'restart' | 'lost' }
  /** The outcome of the most recent write. */
  | { type: 'write-result'; ok: boolean }
  /** Display frame rate notification (measured fps). */
  | { type: 'fps'; value: number }
  /** Microphone meter for the Lip sync tile: overall level (%) and seven dot-column heights (1–9). */
  | { type: 'lip-meter'; level: number; columns: number[] }
  /** The next microphone sample of the Lip sync page's sample run (0–10000). */
  | { type: 'mic-sample'; level: number }
  /** Firmware features changed (demo control). */
  | { type: 'capabilities'; capabilities: Capabilities };

export type DeviceListener = (event: DeviceEvent) => void;

export interface Device {
  readonly name: string;
  /** Web Bluetooth device id; known once paired. */
  readonly id: string;
  readonly firmwareCommit: string;
  readonly capabilities: Capabilities;
  /** Start pairing. Progress arrives as pairing-step and pairing-log events, then connected. */
  pair(): void;
  /** Reconnect to the paired device: connecting, then connected and settings-read. */
  connect(): void;
  disconnect(): void;
  /** Restart the controller: disconnected now, connecting and connected once it is back. */
  restart(): void;
  /** Send a change. A write-result event follows. */
  write(change: DeviceWrite): void;
  /**
   * Readings the app shows: 'live' streams them, 'still' keeps one reading without updates (reduced
   * motion, hidden view), 'off' stops and forgets them.
   */
  stream(kind: TelemetryStream, mode: StreamMode): void;
  /** Demo control: make the next write fail once. */
  failNextWrite(on: boolean): void;
  /** Demo control: drop the link as if the suit went out of range. */
  loseConnection(): void;
  /** Demo control: firmware with or without a feature. */
  setCapability(name: keyof Capabilities, on: boolean): void;
  subscribe(listener: DeviceListener): () => void;
  /** Stop every timer. */
  dispose(): void;
}
