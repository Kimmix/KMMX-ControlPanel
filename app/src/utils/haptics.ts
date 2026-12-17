// vibrateDevice() in the live app. Chrome blocks vibrate() before the first tap, so wait for user activation.
const PATTERNS = { light: 30, success: [30, 80, 30], error: [50, 120, 50, 120, 50] } as const;

export type Buzz = keyof typeof PATTERNS;

export function buzz(kind: Buzz = 'light'): void {
  if (typeof navigator === 'undefined' || !navigator.userActivation?.hasBeenActive) return;
  const pattern = PATTERNS[kind];
  navigator.vibrate?.(typeof pattern === 'number' ? pattern : [...pattern]);
}
