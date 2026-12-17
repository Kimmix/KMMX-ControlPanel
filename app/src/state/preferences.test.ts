import { describe, expect, test } from 'vitest';
import { PALETTE_LIMIT, PALETTE_PRESETS } from './defaults';
import { createPreferences, QUICK_LAYOUT_DEFAULT, shownTiles, trayGroups } from './preferences';

describe('quick settings layout', () => {
  test('defaults: Lip sync, Fan, Glitch, Head on the panel; the rest in the tray', () => {
    expect(shownTiles(QUICK_LAYOUT_DEFAULT)).toEqual(['Lip sync', 'Fan', 'Glitch', 'Head']);
    expect(trayGroups(QUICK_LAYOUT_DEFAULT)).toEqual({ settings: ['Boop', 'Gestures', 'Brightness'], reactions: ['Blink', 'Hearts'] });
  });

  test('remove keeps the order; add appends at the end', () => {
    const prefs = createPreferences();
    prefs.removeTile('Fan');
    prefs.addTile('Hearts');
    prefs.addTile('Fan');
    expect(shownTiles(prefs.quickLayout.value)).toEqual(['Lip sync', 'Glitch', 'Head', 'Hearts', 'Fan']);
  });

  test('an unavailable Fan tile is neither shown nor offered, and keeps its visibility', () => {
    const prefs = createPreferences();
    expect(shownTiles(prefs.quickLayout.value, ['Fan'])).toEqual(['Lip sync', 'Glitch', 'Head']);
    expect(trayGroups(prefs.quickLayout.value, ['Fan']).settings).not.toContain('Fan');
    prefs.removeTile('Fan');
    expect(trayGroups(prefs.quickLayout.value, ['Fan']).settings).not.toContain('Fan');
    expect(trayGroups(prefs.quickLayout.value).settings).toContain('Fan');
  });

  test('empty tray when everything is on the panel', () => {
    const prefs = createPreferences();
    for (const tile of ['Boop', 'Gestures', 'Blink', 'Hearts', 'Brightness'] as const) prefs.addTile(tile);
    expect(trayGroups(prefs.quickLayout.value)).toEqual({ settings: [], reactions: [] });
  });
});

describe('custom palettes (in memory)', () => {
  const colors = (n: number) => ({ led: '#0000' + n.toString(16).padStart(2, '0'), led2: '#111111', cheekColor: '#222222', sparkle: '#333333' });

  test('saves, refuses duplicates and presets, removes', () => {
    const prefs = createPreferences();
    expect(prefs.addPalette(colors(1))).toEqual({ ok: true, index: 0, message: 'Added custom 1.' });
    expect(prefs.addPalette(colors(1))).toEqual({ ok: false, message: 'This palette is already saved.' });
    expect(prefs.addPalette(PALETTE_PRESETS[0]![1])).toEqual({ ok: false, message: 'This palette is already saved.' });
    expect(prefs.addPalette(colors(2))).toMatchObject({ ok: true, message: 'Added custom 2.' });
    expect(prefs.removePalette(0)).toBe('Custom 1 removed.');
    expect(prefs.customPalettes.value).toEqual([colors(2)]);
  });

  test('stops at the limit of 8', () => {
    const prefs = createPreferences();
    for (let i = 0; i < PALETTE_LIMIT; i++) prefs.addPalette(colors(i));
    expect(prefs.addPalette(colors(99)).ok).toBe(false);
    expect(prefs.customPalettes.value).toHaveLength(PALETTE_LIMIT);
  });

  test('keeps only the four palette colours', () => {
    const prefs = createPreferences();
    prefs.addPalette({ ...colors(3), extra: 'x' } as never);
    expect(Object.keys(prefs.customPalettes.value[0]!)).toEqual(['led', 'led2', 'cheekColor', 'sparkle']);
  });
});
