import { describe, expect, test } from 'vitest';
import {
  CHARACTERISTICS, decodeColor, decodeFaceSizes, decodeFirmwareCommit, decodeFps, decodeMotionFlags, decodeOrientation,
  decodeVisemeScales, decodeVisemeScores, decodeVisemeSettings, decodeVisemeStatus, encodeColor, encodeFaceSizes, encodeMotionFlags,
  encodeVisemeScales, encodeVisemeSettings, fromFirmware255, hex, modelName, REQUIRED, sameVisemeSettings, SERVICE_UUID, toFirmware255, UUIDS,
} from './protocol';
import { decodeRead, planWrites, READ_ORDER } from './settingsCodec';
import { SETTINGS_DEFAULTS } from '../state/defaults';

// Byte layouts from the root controller (src/core/*.js) and its tests (tests/viseme-scores.test.cjs,
// tests/orientation.test.cjs). Golden packets are the same bytes those tests use.

const dv = (bytes: readonly number[]) => new DataView(Uint8Array.from(bytes).buffer);
const bytes = (data: Uint8Array) => [...data];

describe('UUIDs', () => {
  test('match src/config/ble-config.js', () => {
    expect(SERVICE_UUID).toBe('c1449275-bf34-40ab-979d-e34a1fdbb129');
    expect(UUIDS.eyeState).toBe('49a36bb2-1c66-4e5c-8ff3-28e55a64beb3');
    expect(UUIDS.fanSpeed).toBe('f1f2f3f4-a1a2-4b1b-c1c2-d1d2d3d4d5f1');
    expect(UUIDS.faceSizes).toBe('b9725d08-7546-4e0b-9b91-486e25012a02');
    expect(UUIDS.slotMachineSpin).toBe('b9725d0a-7546-4e0b-9b91-486e25012a02');
    expect(UUIDS.orientationRecenter).toBe('b9725d0b-7546-4e0b-9b91-486e25012a02');
    // 31 characteristics, all distinct, all lower-case 128-bit UUIDs.
    expect(CHARACTERISTICS).toHaveLength(31);
    expect(new Set(Object.values(UUIDS)).size).toBe(31);
    for (const uuid of Object.values(UUIDS)) expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(REQUIRED).toEqual(['eyeState', 'displayBrightness', 'viseme', 'mouthState', 'hornLedBrightness', 'cheekPanelBrightness', 'cheekBgColor', 'cheekFadeColor', 'reboot']);
  });
});

describe('plain values', () => {
  test('colours are R, G, B bytes', () => {
    expect(bytes(encodeColor('#ff446c'))).toEqual([0xff, 0x44, 0x6c]);
    expect(decodeColor(dv([0xf9, 0x82, 0x6c]))).toBe('#f9826c');
    expect(() => encodeColor('red')).toThrow();
    expect(() => decodeColor(dv([1, 2]))).toThrow();
  });
  test('cheek, thickness and speed are 0–255 on the suit', () => {
    expect([0, 15, 50, 100].map(toFirmware255)).toEqual([0, 38, 128, 255]);
    expect([0, 38, 128, 255].map(fromFirmware255)).toEqual([0, 15, 50, 100]);
  });
  test('motion flags: bit 0 tap … bit 4 boop (0x09 = tap + upside-down)', () => {
    expect(bytes(encodeMotionFlags({ tap: true, petting: false, tilt: false, upsideDown: true, boop: false }))).toEqual([0x09]);
    expect(bytes(encodeMotionFlags({ tap: true, petting: true, tilt: true, upsideDown: true, boop: true }))).toEqual([0x1f]);
    expect(decodeMotionFlags(dv([0x12]))).toEqual({ tap: false, petting: true, tilt: false, upsideDown: false, boop: true });
  });
  test('face sizes are exactly three bytes within 50–200', () => {
    expect(bytes(encodeFaceSizes([100, 50, 200]))).toEqual([100, 50, 200]);
    expect(() => encodeFaceSizes([49, 100, 100])).toThrow();
    expect(decodeFaceSizes(dv([120, 90, 100]))).toEqual([120, 90, 100]);
    expect(decodeFaceSizes(dv([120, 90]))).toBeNull();
  });
  test('firmware commit: 12 hex digits with optional -dirty, else Unavailable', () => {
    const text = (s: string) => new DataView(new TextEncoder().encode(s).buffer);
    expect(decodeFirmwareCommit(text('a1b2c3d4e5f6-dirty'))).toBe('a1b2c3d4e5f6-dirty');
    expect(decodeFirmwareCommit(text('a1b2c3d4e5f6'))).toBe('a1b2c3d4e5f6');
    expect(decodeFirmwareCommit(text('unknown'))).toBe('Unavailable');
  });
  test('display FPS: measured, target', () => {
    expect(decodeFps(dv([58, 60]))).toEqual({ fps: 58, target: 60 });
    expect(() => decodeFps(dv([58]))).toThrow();
  });
  test('model from the fan characteristic', () => {
    expect(modelName(true)).toBe('KMMX V4');
    expect(modelName(false)).toBe('KMMX V2');
  });
});

describe('viseme settings v2 (src/core/viseme.js)', () => {
  test('layout: version 2, float32 threshold, float32 gain, response byte', () => {
    expect(hex(encodeVisemeSettings({ threshold: 700, gain: 1, response: 1 }))).toBe('02 00 00 2f 44 00 00 80 3f 01');
    expect(decodeVisemeSettings(dv([2, 0, 0, 0x2f, 0x44, 0, 0, 0x80, 0x3f, 1]))).toEqual({ threshold: 700, gain: 1, response: 1 });
  });
  test('accepts a low threshold (the firmware range is 0–10000)', () => {
    expect(decodeVisemeSettings(dv([2, 0, 0, 0x50, 0x41, 0, 0, 0x80, 0x3f, 1])).threshold).toBe(13);
    expect(decodeVisemeSettings(new DataView(encodeVisemeSettings({ threshold: 0, gain: 1, response: 1 }).buffer)).threshold).toBe(0);
  });
  test('validates range, version and length', () => {
    expect(() => encodeVisemeSettings({ threshold: -1, gain: 1, response: 1 })).toThrow();
    expect(() => encodeVisemeSettings({ threshold: 10001, gain: 1, response: 1 })).toThrow();
    expect(() => encodeVisemeSettings({ threshold: 700, gain: 4.1, response: 1 })).toThrow();
    expect(() => encodeVisemeSettings({ threshold: 700, gain: 1, response: 3 })).toThrow();
    expect(() => decodeVisemeSettings(dv([3, 0, 0, 0x2f, 0x44, 0, 0, 0x80, 0x3f, 1]))).toThrow(/Update your controller/);
    expect(() => decodeVisemeSettings(dv([2, 0, 0]))).toThrow(/Update your controller/);
  });
  test('readback comparison uses float32 precision', () => {
    const sent = { threshold: 733, gain: 1.05, response: 2 };
    const back = decodeVisemeSettings(new DataView(encodeVisemeSettings(sent).buffer));
    expect(back.gain).not.toBe(1.05);
    expect(sameVisemeSettings(back, sent)).toBe(true);
    expect(sameVisemeSettings(back, { ...sent, response: 1 })).toBe(false);
  });
});

describe('viseme status v3', () => {
  const status = (fields: { rms?: number; gate?: number; shape?: number; opening?: number; mic?: number; result?: number } = {}) => {
    const v = new DataView(new ArrayBuffer(16));
    v.setUint8(0, 3); v.setUint16(1, 7, true); v.setUint16(3, 6, true); v.setFloat32(5, fields.rms ?? 812.5, true);
    v.setUint8(9, fields.gate ?? 1); v.setUint8(10, fields.shape ?? 2); v.setUint8(11, fields.opening ?? 30);
    v.setUint8(14, fields.mic ?? 0); v.setUint8(15, fields.result ?? 0);
    return v;
  };
  test('decodes every field', () => {
    expect(decodeVisemeStatus(status())).toEqual({ accepted: 7, applied: 6, rms: 812.5, gateOpen: true, shape: 2, opening: 30, mic: 0, result: 0 });
    expect(decodeVisemeStatus(status({ mic: 2 })).mic).toBe(2);
  });
  test('rejects bad version, length and out-of-range fields', () => {
    const old = status(); old.setUint8(0, 2);
    expect(() => decodeVisemeStatus(old)).toThrow(/Update your controller/);
    expect(() => decodeVisemeStatus(new DataView(new ArrayBuffer(19)))).toThrow();
    for (const bad of [{ gate: 2 }, { shape: 5 }, { opening: 61 }, { mic: 3 }, { result: 7 }, { rms: -1 }, { rms: NaN }]) {
      expect(() => decodeVisemeStatus(status(bad))).toThrow(/Invalid lip-sync status/);
    }
  });
});

describe('viseme scales v2 (tests/viseme-scores.test.cjs)', () => {
  test('golden packet for 1.63×, 0.01×, 5.00×, 0.00×, 1.00×', () => {
    const encoded = encodeVisemeScales([163, 1, 500, 0, 100]);
    expect(bytes(encoded)).toEqual([2, 163, 0, 1, 0, 244, 1, 0, 0, 100, 0]);
    expect(decodeVisemeScales(new DataView(encoded.buffer))).toEqual([163, 1, 500, 0, 100]);
  });
  test('rejects legacy, wrong-length, wrong-version and out-of-range frames', () => {
    expect(() => decodeVisemeScales(new DataView(new ArrayBuffer(5)))).toThrow(/Update your controller/);
    expect(() => decodeVisemeScales(new DataView(new ArrayBuffer(10)))).toThrow(/Invalid/);
    const frame = encodeVisemeScales([163, 1, 500, 0, 100]);
    frame[0] = 3;
    expect(() => decodeVisemeScales(new DataView(frame.buffer))).toThrow(/Invalid/);
    frame[0] = 2; frame[9] = 245; frame[10] = 1;
    expect(() => decodeVisemeScales(new DataView(frame.buffer))).toThrow(/Invalid/);
    for (const invalid of [[501, 1, 1, 1, 1], [-1, 1, 1, 1, 1], [1.5, 1, 1, 1, 1], [1]]) expect(() => encodeVisemeScales(invalid)).toThrow(/Invalid/);
  });
  test('scores are five bytes or nothing', () => {
    expect(decodeVisemeScores(dv([137, 0, 118, 0, 0]))).toEqual([137, 0, 118, 0, 0]);
    expect(decodeVisemeScores(dv([1]))).toBeNull();
  });
});

describe('orientation v2 (tests/orientation.test.cjs)', () => {
  const packet = (status = 2, pitch = -45, roll = 90) => {
    const v = new DataView(new ArrayBuffer(10));
    v.setUint8(0, 2); v.setUint8(1, status);
    v.setFloat32(2, pitch, true); v.setFloat32(6, roll, true);
    return v;
  };
  test('golden ready packet: pitch −45, roll 90', () => {
    expect(decodeOrientation(dv([2, 2, 0, 0, 0x34, 0xc2, 0, 0, 0xb4, 0x42]))).toEqual({ status: 2, pitch: -45, roll: 90 });
  });
  test('unsupported (V2) and unavailable are statuses, not readings', () => {
    expect(decodeOrientation(packet(0, 0, 0)).status).toBe(0);
    expect(decodeOrientation(packet(1, 0, 0)).status).toBe(1);
  });
  test('rejects wrong lengths, version, status and non-finite ready angles', () => {
    for (const size of [0, 9, 11, 14]) expect(() => decodeOrientation(new DataView(new ArrayBuffer(size)))).toThrow();
    const badVersion = packet(); badVersion.setUint8(0, 1);
    expect(() => decodeOrientation(badVersion)).toThrow();
    expect(() => decodeOrientation(packet(3))).toThrow();
    for (const value of [NaN, Infinity, -Infinity]) {
      expect(() => decodeOrientation(packet(2, value))).toThrow();
      expect(() => decodeOrientation(packet(2, 0, value))).toThrow();
    }
  });
});

describe('panel writes (src/core/control.js encodings)', () => {
  const known = { ...SETTINGS_DEFAULTS.display, ...SETTINGS_DEFAULTS.lip, ...SETTINGS_DEFAULTS.motion, ...SETTINGS_DEFAULTS.cooling };
  const plan = (change: Parameters<typeof planWrites>[0], extra = {}) => planWrites(change, { ...known, ...extra }).map(op => [op.name, hex(op.bytes)]);

  test('expressions, lip sync and slot machine are single bytes', () => {
    expect(plan({ setting: 'eyeState', value: 2 })).toEqual([['eyeState', '02']]);
    expect(plan({ setting: 'mouthState', value: 9 })).toEqual([['mouthState', '09']]);
    expect(plan({ setting: 'lipSync', value: false })).toEqual([['viseme', '00']]);
    expect(plan({ setting: 'slots', value: true })).toEqual([['slotMachineEnable', '01']]);
  });
  test('glitch reaction triggers with the manual strength; spin and recenter are commands; blink and hearts have no characteristic', () => {
    expect(plan({ setting: 'reaction', value: 'glitch' }, { glitchStrength: 70 })).toEqual([['glitchTrigger', '46']]);
    expect(plan({ setting: 'reaction', value: 'blink' })).toEqual([]);
    expect(plan({ setting: 'reaction', value: 'hearts' })).toEqual([]);
    expect(plan({ setting: 'spin' })).toEqual([['slotMachineSpin', '01']]);
    expect(plan({ setting: 'recenter' })).toEqual([['orientationRecenter', '01']]);
  });
  test('display settings', () => {
    expect(plan({ setting: 'config', changes: { displayBrightness: 80 } })).toEqual([['displayBrightness', '50']]);
    expect(plan({ setting: 'config', changes: { horn: 15 } })).toEqual([['hornLedBrightness', '0f']]);
    expect(plan({ setting: 'config', changes: { cheek: 50 } })).toEqual([['cheekPanelBrightness', '80']]);
    expect(plan({ setting: 'config', changes: { cheekColor: '#ff446c', sparkle: '#f9826c' } })).toEqual([['cheekBgColor', 'ff 44 6c'], ['cheekFadeColor', 'f9 82 6c']]);
    expect(plan({ setting: 'config', changes: { led: '#ffa393', led2: '#ff2b5b', effect: 'Gradient' } }))
      .toEqual([['displayEffectColor1', 'ff a3 93'], ['displayEffectColor2', 'ff 2b 5b'], ['displayColorMode', '00']]);
    expect(plan({ setting: 'config', changes: { effect: 'Dual circle' } })).toEqual([['displayColorMode', '05']]);
    expect(plan({ setting: 'config', changes: { thickness: 100, speed: 50, direction: 'Reverse' } }))
      .toEqual([['displayEffectOption1', 'ff'], ['displayEffectOption2', '80'], ['displayEffectOption3', '01']]);
  });
  test('grouped records carry every field: face sizes, motion flags, viseme settings and scales', () => {
    expect(plan({ setting: 'config', changes: { faceMouth: 120 } }, { faceMouth: 120 })).toEqual([['faceSizes', '64 78 64']]);
    expect(plan({ setting: 'config', changes: { tilt: false } }, { tilt: false })).toEqual([['motionEnableFlags', '1b']]);
    expect(plan({ setting: 'config', changes: { gate: 700 } })).toEqual([['visemeSettings', '02 00 00 2f 44 00 00 80 3f 01']]);
    expect(plan({ setting: 'config', changes: { AH: 1.63, EE: .01, OH: 5, OO: 0, TH: 1 } }, { AH: 1.63, EE: .01, OH: 5, OO: 0, TH: 1 }))
      .toEqual([['visemeScales', '02 a3 00 01 00 f4 01 00 00 64 00']]);
    // A reset of all five gestures and the sensitivity: one flags write, one sensitivity write.
    expect(plan({ setting: 'config', changes: { tap: true, petting: true, tilt: true, upsideDown: true, boop: true, tapSensitivity: 50 } }))
      .toEqual([['tapSensitivity', '32'], ['motionEnableFlags', '1f']]);
  });
  test('verify flags, fan and panel-only values', () => {
    expect(planWrites({ setting: 'config', changes: { size: 2 } }, { ...known, size: 2 })[0]?.verify).toBe('visemeSettings');
    expect(plan({ setting: 'config', changes: { fan: 70 } })).toEqual([['fanSpeed', '46']]);
    expect(plan({ setting: 'config', changes: { glitchStrength: 30 } })).toEqual([]);
    expect(() => planWrites({ setting: 'config', changes: { gate: -1 } }, { ...known, gate: -1 })).toThrow();
  });
});

describe('settings read', () => {
  test('decodes every characteristic into panel values', () => {
    const raw = {
      eyeState: dv([2]), mouthState: dv([4]), slotMachineEnable: dv([1]), viseme: dv([0]),
      displayBrightness: dv([60]), hornLedBrightness: dv([40]), cheekPanelBrightness: dv([255]),
      cheekBgColor: dv([0x31, 0x5b, 0xdc]), cheekFadeColor: dv([0x69, 0xed, 0xff]), displayColorMode: dv([4]),
      displayEffectColor1: dv([0xc0, 0xf4, 0xff]), displayEffectColor2: dv([0x42, 0x76, 0xff]),
      displayEffectOption1: dv([0]), displayEffectOption2: dv([128]), displayEffectOption3: dv([1]),
      motionEnableFlags: dv([0x0f]), tapSensitivity: dv([20]), glitchIntensity: dv([90]), fanSpeed: dv([70]),
      faceSizes: dv([120, 90, 100]),
      visemeSettings: new DataView(encodeVisemeSettings({ threshold: 1234.4, gain: 1.5, response: 2 }).buffer),
      visemeScales: new DataView(encodeVisemeScales([350, 130, 150, 110, 100]).buffer),
    };
    expect(decodeRead(raw)).toEqual({
      eyeState: 2, mouthState: 4, slots: true, faceSizes: true,
      values: {
        lipEnabled: false, displayBrightness: 60, horn: 40, cheek: 100, cheekColor: '#315bdc', sparkle: '#69edff', effect: 'Dual spiral',
        led: '#c0f4ff', led2: '#4276ff', thickness: 1, speed: 50, direction: 'Reverse',
        tap: true, petting: true, tilt: true, upsideDown: true, boop: false, tapSensitivity: 20, glitchIntensity: 90, fan: 70,
        faceEye: 120, faceMouth: 90, faceNose: 100, gate: 1234, size: 1.5, response: 'Smooth', AH: 3.5, EE: 1.3, OH: 1.5, OO: 1.1, TH: 1,
      },
    });
  });
  test('skips missing and malformed values (V2: no fan, no face sizes, legacy scales)', () => {
    const result = decodeRead({ eyeState: dv([1]), displayColorMode: dv([9]), faceSizes: dv([1, 2]), visemeScales: dv([35, 13, 15, 11, 10]) });
    expect(result).toEqual({ eyeState: 1, faceSizes: false, values: {} });
  });
  test('reads in the root controller order', () => {
    expect(READ_ORDER.slice(0, 4)).toEqual(['eyeState', 'viseme', 'mouthState', 'slotMachineEnable']);
    expect(new Set(READ_ORDER).size).toBe(READ_ORDER.length);
  });
});
