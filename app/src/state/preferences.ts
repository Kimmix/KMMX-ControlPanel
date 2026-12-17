import { signal } from '@preact/signals';
import { PALETTE_KEYS, PALETTE_LIMIT, PALETTE_PRESETS, SETTINGS_DEFAULTS, type Palette } from './defaults';

// Preferences that survive a restart: the quick settings layout, custom colour palettes and the
// microphone sensitivity (the Lip sync noise gate). storage.ts loads, validates and saves exactly these
// (KMMX-PWA-PLAN.md › Restart and update rules).

export const QUICK_TILES = ['Lip sync', 'Fan', 'Glitch', 'Head', 'Boop', 'Gestures', 'Blink', 'Hearts', 'Brightness'] as const;
export type QuickTile = (typeof QUICK_TILES)[number];
export const REACTION_TILES: ReadonlySet<QuickTile> = new Set(['Glitch', 'Blink', 'Hearts']);

export interface QuickLayout {
  /** Every tile in panel order; hidden tiles keep their place until added back at the end. */
  order: QuickTile[];
  hidden: QuickTile[];
}

export const QUICK_LAYOUT_DEFAULT: QuickLayout = { order: [...QUICK_TILES], hidden: ['Boop', 'Gestures', 'Blink', 'Hearts', 'Brightness'] };

export function removeTile(layout: QuickLayout, tile: QuickTile): QuickLayout {
  return layout.hidden.includes(tile) ? layout : { ...layout, hidden: [...layout.hidden, tile] };
}

/** Adding a tile back appends it at the end of the panel. */
export function addTile(layout: QuickLayout, tile: QuickTile): QuickLayout {
  return { order: [...layout.order.filter(name => name !== tile), tile], hidden: layout.hidden.filter(name => name !== tile) };
}

/** Tiles on the panel, in order. `unavailable` tiles (Fan without a fan) are left out but keep their visibility. */
export function shownTiles(layout: QuickLayout, unavailable: readonly QuickTile[] = []): QuickTile[] {
  return layout.order.filter(tile => !layout.hidden.includes(tile) && !unavailable.includes(tile));
}

/** The edit tray: hidden tiles that can be added, split into settings and reactions. */
export function trayGroups(layout: QuickLayout, unavailable: readonly QuickTile[] = []): { settings: QuickTile[]; reactions: QuickTile[] } {
  const hidden = layout.order.filter(tile => layout.hidden.includes(tile) && !unavailable.includes(tile));
  return { settings: hidden.filter(tile => !REACTION_TILES.has(tile)), reactions: hidden.filter(tile => REACTION_TILES.has(tile)) };
}

export const samePalette = (a: Palette, b: Palette) => PALETTE_KEYS.every(key => a[key] === b[key]);

export type PaletteResult = { ok: true; index: number; message: string } | { ok: false; message: string };

export type Preferences = ReturnType<typeof createPreferences>;

export interface InitialPreferences {
  quickLayout?: QuickLayout;
  customPalettes?: Palette[];
  micSensitivity?: number;
}

export function createPreferences(initial: InitialPreferences = {}) {
  const quickLayout = signal<QuickLayout>(initial.quickLayout ?? QUICK_LAYOUT_DEFAULT);
  const customPalettes = signal<Palette[]>(initial.customPalettes ?? []);
  /** The committed noise gate: set when a gate change is committed (slider change, marker release, reset), not while dragging. */
  const micSensitivity = signal(initial.micSensitivity ?? SETTINGS_DEFAULTS.lip.gate);

  return {
    quickLayout,
    customPalettes,
    micSensitivity,
    removeTile(tile: QuickTile) { quickLayout.value = removeTile(quickLayout.peek(), tile); },
    addTile(tile: QuickTile) { quickLayout.value = addTile(quickLayout.peek(), tile); },

    /** New palette from the current colours: refused when it matches a preset or a saved one, or at the limit. */
    addPalette(colors: Palette): PaletteResult {
      const saved = customPalettes.peek();
      if (saved.length >= PALETTE_LIMIT) return { ok: false, message: '' };
      const picked = Object.fromEntries(PALETTE_KEYS.map(key => [key, colors[key]])) as Palette;
      if ([...PALETTE_PRESETS.map(([, preset]) => preset), ...saved].some(other => samePalette(other, picked))) {
        return { ok: false, message: 'This palette is already saved.' };
      }
      customPalettes.value = [...saved, picked];
      return { ok: true, index: saved.length, message: 'Added custom ' + (saved.length + 1) + '.' };
    },
    removePalette(index: number): string {
      customPalettes.value = customPalettes.peek().filter((_, i) => i !== index);
      return 'Custom ' + (index + 1) + ' removed.';
    },
  };
}
