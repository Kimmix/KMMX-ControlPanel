import type { PairingPercent } from '../device/types';

// Pairing progress as the splash shows it (docs/REFERENCE.md › Transitions and timers).

export const PAIRING_STEPS: readonly PairingPercent[] = [30, 50, 65, 75, 90, 100];
export const STEP_LABELS = ['Find', 'Link', 'Load', 'Sync', 'Read', 'Ready'] as const;

export type PairingStage = 'idle' | 'search' | 'connect' | 'load' | 'done';

export interface LogLine {
  text: string;
  /** A pairing step (as opposed to an extra log line); gets "ok" once the next step starts. */
  step?: boolean;
  status?: 'ok';
  final?: boolean;
}

export interface PairingState {
  percent: 0 | PairingPercent;
  lines: LogLine[];
  /** Why the last attempt stopped (a real controller only); the splash is idle again. */
  error?: string;
}

export const PAIRING_IDLE: PairingState = { percent: 0, lines: [] };

export function stageFor(percent: number): PairingStage {
  return percent >= 100 ? 'done' : percent >= 65 ? 'load' : percent >= 50 ? 'connect' : percent > 0 ? 'search' : 'idle';
}

/** "[01.50] message", seconds since pairing began. */
export function logLine(at: number, message: string): string {
  return '[' + (at / 1000).toFixed(2).padStart(5, '0') + '] ' + message;
}

export function addStep(state: PairingState, percent: PairingPercent, message: string, at: number): PairingState {
  const lines = state.lines.map(line => ({ ...line }));
  const open = lines.findLast(line => line.step && !line.status);
  if (open) open.status = 'ok';
  lines.push({ text: logLine(at, message), step: true, final: percent === 100 });
  return { percent, lines };
}

export function addLog(state: PairingState, message: string, at: number): PairingState {
  return { ...state, lines: [...state.lines, { text: logLine(at, message) }] };
}

/** Pairing stopped: back to idle with the reason logged, so Connect can be tapped again. */
export function failPairing(state: PairingState, message: string, at: number): PairingState {
  return { percent: 0, lines: [...state.lines, { text: logLine(at, message) }], error: message };
}
