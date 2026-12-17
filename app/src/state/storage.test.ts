import { describe, expect, test, vi } from 'vitest';
import { createSimulator } from '../device/simulator';
import { PALETTE_LIMIT, SETTINGS_DEFAULTS } from './defaults';
import { createPreferences, QUICK_LAYOUT_DEFAULT, QUICK_TILES } from './preferences';
import { createSession } from './session';
import { loadPrefs, parsePrefs, persistPreferences, PREFS_DEFAULTS, PREFS_KEY, savePrefs, serializePrefs, type StorageLike, type StoredPrefs } from './storage';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: StorageLike & { data: Map<string, string> } = {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
  return storage;
}

const palette = (n: number) => ({ led: '#0000' + n.toString(16).padStart(2, '0'), led2: '#111111', cheekColor: '#222222', sparkle: '#333333' });

const SAVED: StoredPrefs = {
  quickLayout: { order: ['Fan', 'Lip sync', 'Glitch', 'Head', 'Boop', 'Gestures', 'Blink', 'Hearts', 'Brightness'], hidden: ['Glitch', 'Boop'] },
  customPalettes: [palette(1), palette(2)],
  micSensitivity: 2400,
};

const stored = (data: Record<string, unknown>) => JSON.stringify({ ...JSON.parse(serializePrefs(SAVED)) as object, ...data });

describe('load', () => {
  test('round trip', () => {
    const storage = memoryStorage();
    expect(savePrefs(storage, SAVED)).toBe(true);
    expect(loadPrefs(storage)).toEqual(SAVED);
  });

  test('missing key gives the defaults', () => {
    expect(loadPrefs(memoryStorage())).toEqual(PREFS_DEFAULTS);
    expect(PREFS_DEFAULTS).toEqual({ quickLayout: QUICK_LAYOUT_DEFAULT, customPalettes: [], micSensitivity: SETTINGS_DEFAULTS.lip.gate });
  });

  test('malformed JSON, non-objects and a wrong version are ignored', () => {
    for (const raw of ['{', 'not json', 'null', '42', '[]', '"x"', stored({ version: 2 }), stored({ version: '1' }), stored({ version: undefined })]) {
      expect(parsePrefs(raw)).toEqual(PREFS_DEFAULTS);
    }
  });

  test('each invalid field falls back alone; the valid ones are kept', () => {
    const cases: [Record<string, unknown>, Partial<StoredPrefs>][] = [
      [{ quickLayout: 'grid' }, { quickLayout: QUICK_LAYOUT_DEFAULT }],
      [{ quickLayout: { order: [...QUICK_TILES, 'Disco'], hidden: ['Boop'] } }, { quickLayout: { order: QUICK_LAYOUT_DEFAULT.order, hidden: ['Boop'] } }],
      [{ quickLayout: { order: QUICK_TILES.slice(1), hidden: [] } }, { quickLayout: { order: QUICK_LAYOUT_DEFAULT.order, hidden: [] } }],
      [{ quickLayout: { order: [...QUICK_TILES.slice(1), 'Lip sync'], hidden: ['Fan', 'Fan'] } }, { quickLayout: { order: [...QUICK_TILES.slice(1), 'Lip sync'], hidden: QUICK_LAYOUT_DEFAULT.hidden } }],
      [{ quickLayout: { order: SAVED.quickLayout.order, hidden: 'Fan' } }, { quickLayout: { order: SAVED.quickLayout.order, hidden: QUICK_LAYOUT_DEFAULT.hidden } }],
      [{ customPalettes: { 0: palette(1) } }, { customPalettes: [] }],
      [{ customPalettes: [palette(1), { ...palette(2), led: 'red' }, { ...palette(3), sparkle: 3 }, null, palette(4)] }, { customPalettes: [palette(1), palette(4)] }],
      [{ customPalettes: [{ led: '#ABCDEF', led2: '#111111', cheekColor: '#222222', sparkle: '#333333', extra: 'x' }] }, { customPalettes: [{ led: '#abcdef', led2: '#111111', cheekColor: '#222222', sparkle: '#333333' }] }],
      [{ micSensitivity: '2400' }, { micSensitivity: 700 }],
      [{ micSensitivity: null }, { micSensitivity: 700 }],
    ];
    for (const [data, expected] of cases) expect(parsePrefs(stored(data)), JSON.stringify(data)).toEqual({ ...SAVED, ...expected });
  });

  test('out-of-range or fractional sensitivity falls back to the default gate', () => {
    for (const micSensitivity of [49, 10001, -1, 700.5, Number.MAX_VALUE]) {
      expect(parsePrefs(stored({ micSensitivity })).micSensitivity).toBe(700);
    }
    expect(parsePrefs(stored({ micSensitivity: 50 })).micSensitivity).toBe(50);
    expect(parsePrefs(stored({ micSensitivity: 10000 })).micSensitivity).toBe(10000);
  });

  test('more than 8 palettes drops the list', () => {
    const many = Array.from({ length: PALETTE_LIMIT + 1 }, (_, i) => palette(i));
    expect(parsePrefs(stored({ customPalettes: many })).customPalettes).toEqual([]);
    expect(parsePrefs(stored({ customPalettes: many.slice(0, PALETTE_LIMIT) })).customPalettes).toHaveLength(PALETTE_LIMIT);
  });
});

describe('unavailable storage', () => {
  const throwing: StorageLike = {
    getItem: () => { throw new DOMException('denied', 'SecurityError'); },
    setItem: () => { throw new DOMException('full', 'QuotaExceededError'); },
  };

  test('no storage, or getItem throwing, gives the defaults', () => {
    expect(loadPrefs(null)).toEqual(PREFS_DEFAULTS);
    expect(loadPrefs(throwing)).toEqual(PREFS_DEFAULTS);
  });

  test('setItem throwing keeps the in-memory preferences working', () => {
    expect(savePrefs(throwing, SAVED)).toBe(false);
    expect(savePrefs(null, SAVED)).toBe(false);
    const prefs = createPreferences(loadPrefs(throwing));
    const stop = persistPreferences(prefs, throwing);
    expect(prefs.addPalette(palette(1)).ok).toBe(true);
    prefs.removeTile('Fan');
    expect(prefs.customPalettes.value).toEqual([palette(1)]);
    expect(prefs.quickLayout.value.hidden).toContain('Fan');
    stop();
  });
});

describe('saving', () => {
  test('every committed preference change is written at once', () => {
    const storage = memoryStorage();
    const prefs = createPreferences(loadPrefs(storage));
    const stop = persistPreferences(prefs, storage);
    const read = () => parsePrefs(storage.data.get(PREFS_KEY) ?? null);
    prefs.addPalette(palette(5));
    expect(read().customPalettes).toEqual([palette(5)]);
    prefs.addTile('Hearts');
    expect(read().quickLayout.order.at(-1)).toBe('Hearts');
    prefs.micSensitivity.value = 1234;
    expect(read().micSensitivity).toBe(1234);
    stop();
  });

  test('a later launch restores them', () => {
    const storage = memoryStorage({ [PREFS_KEY]: serializePrefs(SAVED) });
    const prefs = createPreferences(loadPrefs(storage));
    expect(prefs.quickLayout.value).toEqual(SAVED.quickLayout);
    expect(prefs.customPalettes.value).toEqual(SAVED.customPalettes);
    expect(prefs.micSensitivity.value).toBe(2400);
  });

  test('only the allowlist is written; live gate drags and other settings are not', () => {
    vi.useFakeTimers();
    try {
      const storage = memoryStorage();
      const setItem = vi.spyOn(storage, 'setItem');
      const prefs = createPreferences(loadPrefs(storage));
      const stop = persistPreferences(prefs, storage);
      const session = createSession(createSimulator(), {
        initial: { gate: prefs.micSensitivity.peek() },
        onCommit: changes => { if (changes.gate !== undefined) prefs.micSensitivity.value = changes.gate; },
      });
      const writes = setItem.mock.calls.length;

      // Live values and transient state: nothing saved.
      session.setSetting('gate', 3000);
      session.setSetting('displayBrightness', 10);
      session.changeSetting('fan', 90);
      session.selectExpression('eyes', 'Heart');
      session.pair();
      vi.advanceTimersByTime(10_000);
      expect(session.connection.value.connected).toBe(true);
      expect(setItem.mock.calls.length).toBe(writes);

      // The gate is committed on release: saved.
      session.commitSetting('gate', 'lip-page');
      expect(setItem.mock.calls.length).toBe(writes + 1);
      const json = JSON.parse(storage.data.get(PREFS_KEY)!) as Record<string, unknown>;
      expect(Object.keys(json).sort()).toEqual(['customPalettes', 'micSensitivity', 'quickLayout', 'version']);
      expect(json.micSensitivity).toBe(3000);
      expect(JSON.stringify(json)).not.toMatch(/eyes|connected|displayBrightness|"fan"|gate/);

      // A card reset commits the default gate.
      session.resetSettings(['gate']);
      expect(parsePrefs(storage.data.get(PREFS_KEY)!).micSensitivity).toBe(700);
      stop();
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  test('a new session starts from the saved gate and mockup defaults for everything else', () => {
    const session = createSession(createSimulator(), { initial: { gate: 2400 } });
    expect(session.settings.value).toEqual({ ...SETTINGS_DEFAULTS, lip: { ...SETTINGS_DEFAULTS.lip, gate: 2400 } });
    expect(session.connection.value.connected).toBe(false);
    session.dispose();
  });
});
