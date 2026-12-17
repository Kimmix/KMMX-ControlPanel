// Opt-in debug log for real hardware (app/docs/HARDWARE-TEST.md). Off by default. Turn it on with
// ?debug=ble in the address, or once for this browser with
//   localStorage.setItem('kmmx-panel:debug', 'ble')
// Lines go to the console as "[kmmx-ble] …".

export const DEBUG_KEY = 'kmmx-panel:debug';

export type DebugLog = (...parts: unknown[]) => void;

export function debugEnabled(): boolean {
  try {
    if (new URLSearchParams(location.search).get('debug') === 'ble') return true;
    return localStorage.getItem(DEBUG_KEY) === 'ble';
  } catch {
    return false;
  }
}

const silent: DebugLog = () => {};

export function createDebugLog(enabled = debugEnabled()): DebugLog {
  if (!enabled) return silent;
  const start = performance.now();
  return (...parts) => console.info('[kmmx-ble] +' + ((performance.now() - start) / 1000).toFixed(2) + 's', ...parts);
}
