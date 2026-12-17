import { effect } from '@preact/signals';
import { PALETTE_KEYS, PALETTE_LIMIT, RANGES, SETTINGS_DEFAULTS, type Palette } from './defaults';
import { QUICK_LAYOUT_DEFAULT, QUICK_TILES, type Preferences, type QuickLayout, type QuickTile } from './preferences';

// Saved preferences (KMMX-PWA-PLAN.md › Restart and update rules). Only this allowlist is stored:
// the quick settings layout, custom palettes and the microphone sensitivity (the Lip sync noise gate).
// Everything else (connection, expression, device levels, readings, timers, navigation) resets on launch.
// Each field is validated on its own; a bad field falls back to its default and the rest are kept.

export const PREFS_KEY = 'kmmx-panel:prefs:v1';
export const PREFS_VERSION = 1;

export interface StoredPrefs {
  quickLayout: QuickLayout;
  customPalettes: Palette[];
  /** Lip sync noise gate (RANGES.gate: 50–10000, step 1). */
  micSensitivity: number;
}

export const PREFS_DEFAULTS: StoredPrefs = {
  quickLayout: QUICK_LAYOUT_DEFAULT,
  customPalettes: [],
  micSensitivity: SETTINGS_DEFAULTS.lip.gate,
};

/** The part of Storage this module uses, so tests can pass a fake. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const COLOR = /^#[0-9a-f]{6}$/i;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isTile = (value: unknown): value is QuickTile => (QUICK_TILES as readonly unknown[]).includes(value);
const uniqueTiles = (value: unknown): value is QuickTile[] => Array.isArray(value) && value.every(isTile) && new Set(value).size === value.length;

/** Every tile exactly once. */
function parseOrder(value: unknown): QuickTile[] | null {
  return uniqueTiles(value) && value.length === QUICK_TILES.length ? [...value] : null;
}

function parseHidden(value: unknown): QuickTile[] | null {
  return uniqueTiles(value) ? [...value] : null;
}

function parsePalette(value: unknown): Palette | null {
  if (!isRecord(value)) return null;
  const colors = PALETTE_KEYS.map(key => value[key]);
  if (!colors.every(color => typeof color === 'string' && COLOR.test(color))) return null;
  return Object.fromEntries(PALETTE_KEYS.map((key, i) => [key, (colors[i] as string).toLowerCase()])) as Palette;
}

/** Up to 8 palettes; a list over the limit is dropped whole, a bad entry on its own. */
function parsePalettes(value: unknown): Palette[] | null {
  if (!Array.isArray(value) || value.length > PALETTE_LIMIT) return null;
  return value.map(parsePalette).filter((palette): palette is Palette => palette !== null);
}

function parseSensitivity(value: unknown): number | null {
  const { min, max } = RANGES.gate;
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

/** Stored JSON → preferences. Missing, malformed or other-version data gives the defaults. */
export function parsePrefs(raw: string | null): StoredPrefs {
  if (raw === null) return PREFS_DEFAULTS;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return PREFS_DEFAULTS;
  }
  if (!isRecord(data) || data.version !== PREFS_VERSION) return PREFS_DEFAULTS;
  const layout = isRecord(data.quickLayout) ? data.quickLayout : {};
  return {
    quickLayout: {
      order: parseOrder(layout.order) ?? QUICK_LAYOUT_DEFAULT.order,
      hidden: parseHidden(layout.hidden) ?? QUICK_LAYOUT_DEFAULT.hidden,
    },
    customPalettes: parsePalettes(data.customPalettes) ?? PREFS_DEFAULTS.customPalettes,
    micSensitivity: parseSensitivity(data.micSensitivity) ?? PREFS_DEFAULTS.micSensitivity,
  };
}

export function serializePrefs(prefs: StoredPrefs): string {
  return JSON.stringify({
    version: PREFS_VERSION,
    quickLayout: { order: prefs.quickLayout.order, hidden: prefs.quickLayout.hidden },
    customPalettes: prefs.customPalettes.map(palette => Object.fromEntries(PALETTE_KEYS.map(key => [key, palette[key]]))),
    micSensitivity: prefs.micSensitivity,
  });
}

/** window.localStorage, or null where the browser refuses it (blocked storage, sandboxed frames). */
export function browserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadPrefs(storage: StorageLike | null): StoredPrefs {
  if (!storage) return PREFS_DEFAULTS;
  try {
    return parsePrefs(storage.getItem(PREFS_KEY));
  } catch {
    return PREFS_DEFAULTS;
  }
}

/** False when the write failed (quota, blocked storage); the app keeps its in-memory values. */
export function savePrefs(storage: StorageLike | null, prefs: StoredPrefs): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PREFS_KEY, serializePrefs(prefs));
    return true;
  } catch {
    return false;
  }
}

/** Save every committed change as it happens (no debounce, so an automatic reload loses nothing). Returns the stop function. */
export function persistPreferences(preferences: Preferences, storage: StorageLike | null): () => void {
  let last: string | null = null;
  return effect(() => {
    const prefs: StoredPrefs = {
      quickLayout: preferences.quickLayout.value,
      customPalettes: preferences.customPalettes.value,
      micSensitivity: preferences.micSensitivity.value,
    };
    const json = serializePrefs(prefs);
    if (json === last) return;
    if (savePrefs(storage, prefs)) last = json;
  });
}
