import { createBleDevice } from './bluetooth';
import { createSimulator } from './simulator';
import type { Device } from './types';
import { browserBluetooth, type BtBluetooth } from './webBluetooth';

// Which device the session gets at startup. A real suit over Web Bluetooth by default; the simulator
// (demo mode) with ?demo in the address or where the browser has no Web Bluetooth. Switching reloads
// the page (the splash's "Try the demo" link), so a session only ever has one kind of device.

export function wantsDemo(search: string, bluetooth: BtBluetooth | undefined): boolean {
  return new URLSearchParams(search).has('demo') || !bluetooth;
}

export function chooseDevice(search = location.search, bluetooth = browserBluetooth()): Device {
  return wantsDemo(search, bluetooth) || !bluetooth ? createSimulator() : createBleDevice({ bluetooth });
}
