import type { MicStatus } from '../device/types';
import { VISEMES, type LipSettings, type Viseme } from './defaults';

// Lip sync page readings derived from the sample run (docs/REFERENCE.md › Lip sync). Pure, so tests and
// the Bluetooth details list share them.

/** A real suit sends its viseme status, and so a microphone reading, 10 times a second (BLE_INTERFACE.md › Status). */
export const SUIT_SAMPLE_MS = 100;

const BASE_SCORES: Record<Viseme, number> = { AH: 22, EE: 21, OH: 16, OO: 12, TH: 7 };

/** Mouth-shape scores for the latest level: base × sensitivity, capped at 100; all 0 below the gate. */
export function visemeScores(level: number, lip: LipSettings): number[] {
  return VISEMES.map(name => (lip.gate > level ? 0 : Math.min(100, Math.round(BASE_SCORES[name] * lip[name]))));
}

/** Shapes with a score, highest first (stable for ties, as Array.prototype.sort is). */
export function rankVisemes(scores: readonly number[]): Viseme[] {
  return VISEMES.filter((_, i) => scores[i]).sort((a, b) => (scores[VISEMES.indexOf(b)] ?? 0) - (scores[VISEMES.indexOf(a)] ?? 0));
}

export interface MicStats { min: number; avg: number; max: number }

export function micStats(samples: readonly number[]): MicStats {
  return {
    min: Math.min(...samples),
    max: Math.max(...samples),
    avg: Math.round(samples.reduce((sum, n) => sum + n, 0) / samples.length),
  };
}

/**
 * Top of the microphone gauge and history: room above the loudest recent reading and the noise gate,
 * rounded up to a round step so the scale doesn't jitter, from 100 to the full 10000.
 */
export function micScale(samples: readonly number[], gate: number): number {
  const need = Math.max(100, gate * 1.25, ...samples.map(n => n * 1.1));
  const power = 10 ** Math.floor(Math.log10(need));
  const step = [1, 1.5, 2, 3, 5, 7.5, 10].find(m => m * power >= need)! * power;
  return Math.min(10000, step);
}

export type LipStatusInput = {
  lipFailed: boolean; lipEnabled: boolean; connected: boolean;
  /** The suit's microphone fault (real controllers only). */
  mic?: MicStatus;
};

/** Gauge top, as 1.0 had it: 100, or room above the noise gate. It doesn't follow the readings. */
export function gaugeScale(gate: number): number {
  return Math.min(10000, Math.max(100, gate * 1.25));
}

/** Status card text, first match wins; empty when everything is working. */
export function lipStatus({ lipFailed, lipEnabled, connected, mic = 'ok' }: LipStatusInput): string {
  if (lipFailed) return "Couldn't save the last lip sync change. Try again.";
  if (!lipEnabled) return 'Lip sync is off. Manual mouth controls are enabled.';
  if (!connected) return 'Controller disconnected. Waiting for microphone status.';
  if (mic === 'init-error') return "The suit's microphone didn't start. Restart the controller to use lip sync.";
  if (mic === 'read-error') return "The suit's microphone isn't responding. Lip sync resumes when it recovers.";
  return '';
}
