// Connection flags and the labels derived from them (docs/REFERENCE.md › Connection model).

export interface ConnectionState {
  connected: boolean;
  paired: boolean;
  connecting: boolean;
  loading: boolean;
  restarting: boolean;
  busy: boolean;
  writeError: boolean;
}

/** Launch state: nothing paired, the splash is up. */
export const DISCONNECTED: ConnectionState = {
  connected: false, paired: false, connecting: false, loading: false, restarting: false, busy: false, writeError: false,
};

export interface ConnectionStatus {
  /** Full status for the device dialog and the device button's accessible name. */
  long: string;
  /** Short form in the header. */
  short: string;
}

export function connectionStatus(c: ConnectionState): ConnectionStatus {
  if (!c.connected) {
    if (c.connecting) return { long: 'Connecting…', short: 'Connecting…' };
    if (c.restarting) return { long: 'Disconnected · restarting', short: 'Restarting…' };
    return { long: 'Disconnected', short: 'Disconnected' };
  }
  if (c.loading) return { long: 'Reading settings…', short: 'Reading…' };
  if (c.writeError) return { long: 'Update failed', short: 'Update failed' };
  if (c.busy) return { long: 'Updating settings…', short: 'Updating…' };
  return { long: 'Connected', short: 'Connected' };
}

/** Page-level state classes used by the styles (offline, busy, write-error, loading). */
export function connectionClasses(c: ConnectionState): string {
  return [
    !c.connected && 'offline',
    c.connected && (c.busy || c.loading) && 'busy',
    c.connected && c.writeError && 'write-error',
    c.loading && 'loading',
  ].filter(Boolean).join(' ');
}
