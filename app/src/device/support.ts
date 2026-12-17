/** Feature detection only: whether this browser exposes Web Bluetooth. Nothing is requested. */
export function browserHasBluetooth(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}
