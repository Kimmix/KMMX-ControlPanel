import { faceArt, type EyeName, type MouthName } from '../assets/face-art';
import type { DotIconName } from '../assets/dot-icons';

// Mockup defaults and ranges for live device values (docs/REFERENCE.md › Controls). They reset on every launch.

export const EFFECTS = ['Gradient', 'Spiral', 'Plasma', 'Radial', 'Dual spiral', 'Dual circle'] as const;
export type FaceEffect = (typeof EFFECTS)[number];
export const DIRECTIONS = ['Forward', 'Reverse'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const RESPONSES = ['Snappy', 'Natural', 'Smooth'] as const;
export type Response = (typeof RESPONSES)[number];
export const VISEMES = ['AH', 'EE', 'OH', 'OO', 'TH'] as const;
export type Viseme = (typeof VISEMES)[number];
export const GESTURES = ['tap', 'petting', 'tilt', 'upsideDown', 'boop'] as const;
export type Gesture = (typeof GESTURES)[number];

export interface DisplaySettings {
  displayBrightness: number;
  horn: number;
  cheek: number;
  faceEye: number;
  faceMouth: number;
  faceNose: number;
  led: string;
  led2: string;
  cheekColor: string;
  sparkle: string;
  effect: FaceEffect;
  thickness: number;
  speed: number;
  direction: Direction;
}

export interface LipSettings extends Record<Viseme, number> {
  lipEnabled: boolean;
  gate: number;
  size: number;
  response: Response;
}

export interface MotionSettings extends Record<Gesture, boolean> {
  tapSensitivity: number;
  glitchIntensity: number;
  glitchStrength: number;
}

export interface CoolingSettings {
  fan: number;
}

export interface DeviceSettings {
  display: DisplaySettings;
  lip: LipSettings;
  motion: MotionSettings;
  cooling: CoolingSettings;
}

/** Every setting in one flat record (keys are unique across categories). */
export type FlatSettings = DisplaySettings & LipSettings & MotionSettings & CoolingSettings;

export type SettingsCategory = keyof DeviceSettings;
/** Every setting key, across categories (keys are unique, as in the mockup). */
export type SettingKey = { [C in SettingsCategory]: keyof DeviceSettings[C] }[SettingsCategory];

export const SETTINGS_DEFAULTS: DeviceSettings = {
  display: {
    displayBrightness: 80, horn: 15, cheek: 15, faceEye: 100, faceMouth: 100, faceNose: 100,
    led: '#ff446c', led2: '#ff446c', cheekColor: '#ff446c', sparkle: '#f9826c',
    effect: 'Gradient', thickness: 50, speed: 50, direction: 'Forward',
  },
  lip: { lipEnabled: true, gate: 700, size: 1, response: 'Natural', AH: 3.5, EE: 1.3, OH: 1.5, OO: 1.1, TH: 1 },
  motion: { tap: true, petting: true, tilt: true, upsideDown: true, boop: true, tapSensitivity: 50, glitchIntensity: 50, glitchStrength: 50 },
  cooling: { fan: 35 },
};

/** Which category a key belongs to. */
export const CATEGORY_OF = Object.fromEntries(
  (Object.keys(SETTINGS_DEFAULTS) as SettingsCategory[]).flatMap(category => Object.keys(SETTINGS_DEFAULTS[category]).map(key => [key, category])),
) as Record<SettingKey, SettingsCategory>;

export interface RangeSpec {
  label: string;
  min: number;
  max: number;
  step: number;
  /** '%', '×' (shown with two decimals) or '' */
  unit: string;
  icon?: DotIconName;
  /**
   * Curved slider: the value at the middle of the track. Small values get more of the track (log-like),
   * still reaching min at the left; with min > 0 it is an exact log scale when mid is the geometric mean.
   */
  mid?: number;
}

/** Slider ranges (docs/REFERENCE.md › Controls). */
export const RANGES = {
  displayBrightness: { label: 'Face brightness', min: 0, max: 100, step: 1, unit: '%', icon: 'sun', mid: 25 },
  horn: { label: 'Horn brightness', min: 0, max: 100, step: 1, unit: '%', icon: 'horn', mid: 25 },
  cheek: { label: 'Cheek brightness', min: 0, max: 100, step: 1, unit: '%', icon: 'cheek', mid: 25 },
  faceEye: { label: 'Eyes', min: 50, max: 200, step: 5, unit: '%', icon: 'eye' },
  faceMouth: { label: 'Mouth', min: 50, max: 200, step: 5, unit: '%', icon: 'mouth' },
  faceNose: { label: 'Nose', min: 50, max: 200, step: 5, unit: '%', icon: 'nose' },
  thickness: { label: 'Thickness', min: 1, max: 100, step: 1, unit: '%', icon: 'thick' },
  speed: { label: 'Speed', min: 0, max: 100, step: 1, unit: '%', icon: 'speed' },
  gate: { label: 'Noise gate', min: 0, max: 10000, step: 1, unit: '', icon: 'mic', mid: 500 },
  size: { label: 'Mouth size', min: .25, max: 4, step: .05, unit: '×', icon: 'wave', mid: 1 },
  tapSensitivity: { label: 'Tap sensitivity', min: 0, max: 100, step: 1, unit: '%', icon: 'sense' },
  glitchIntensity: { label: 'Automatic glitch intensity', min: 0, max: 100, step: 1, unit: '%', icon: 'bolt' },
  glitchStrength: { label: 'Manual effect strength', min: 0, max: 100, step: 1, unit: '%', icon: 'bolt' },
  fan: { label: 'Fan speed', min: 0, max: 100, step: 1, unit: '%', icon: 'fan' },
  AH: { label: 'AH sensitivity', min: 0, max: 5, step: .01, unit: '×', mid: 1 },
  EE: { label: 'EE sensitivity', min: 0, max: 5, step: .01, unit: '×', mid: 1 },
  OH: { label: 'OH sensitivity', min: 0, max: 5, step: .01, unit: '×', mid: 1 },
  OO: { label: 'OO sensitivity', min: 0, max: 5, step: .01, unit: '×', mid: 1 },
  TH: { label: 'TH sensitivity', min: 0, max: 5, step: .01, unit: '×', mid: 1 },
} as const satisfies Record<string, RangeSpec>;
export type RangeKey = keyof typeof RANGES;

/** Output text: × values with two decimals, others the value plus its unit. */
export function formatRange(key: RangeKey, value: number): string {
  const { unit } = RANGES[key];
  return (unit === '×' ? value.toFixed(2) : String(value)) + unit;
}

/** Track positions of a slider's input (curved sliders): fine enough that every step near min is reachable by dragging. */
export const TRACK_STEPS = 1000;

/** The curve's growth: with r = ((max − mid)/(mid − min))², v = min + (max − min)·(rᵗ − 1)/(r − 1) puts mid at t = ½. */
function curve(key: RangeKey): { min: number; max: number; r: number } | null {
  const { min, max, mid } = RANGES[key] as RangeSpec;
  if (mid === undefined) return null;
  return { min, max, r: ((max - mid) / (mid - min)) ** 2 };
}

/** Where a value sits along the track, 0–1 (straight for linear sliders, log-like for curved ones). */
export function rangePosition(key: RangeKey, value: number): number {
  const { min, max } = RANGES[key];
  const c = curve(key);
  const t = c ? Math.log(1 + (value - min) * (c.r - 1) / (max - min)) / Math.log(c.r) : (value - min) / (max - min);
  return Math.min(1, Math.max(0, t));
}

/** The value at a track position (0–1), rounded to the slider's step. */
export function rangeValue(key: RangeKey, position: number): number {
  const { min, max, step } = RANGES[key];
  const c = curve(key);
  const t = Math.min(1, Math.max(0, position));
  const raw = c ? min + (max - min) * (c.r ** t - 1) / (c.r - 1) : min + t * (max - min);
  return +Math.min(max, Math.max(min, min + Math.round((raw - min) / step) * step)).toFixed(6);
}

/** Slider fill: the value's track position, as a %. */
export function rangeFill(key: RangeKey, value: number): string {
  return 100 * rangePosition(key, value) + '%';
}

export const OPTION_ICONS: Partial<Record<string, DotIconName>> = {
  Gradient: 'gradient', Spiral: 'spiral', Plasma: 'plasma', Radial: 'radial', 'Dual spiral': 'dualspiral', 'Dual circle': 'dualcircle',
  Snappy: 'bolt', Natural: 'wave', Smooth: 'smooth', Tap: 'hand', Petting: 'palm', Tilt: 'cube', 'Upside-down': 'upside', Boop: 'boop',
};

export const GESTURE_LABELS: Record<Gesture, string> = { tap: 'Tap', petting: 'Petting', tilt: 'Tilt', upsideDown: 'Upside-down', boop: 'Boop' };

export const FAN_PRESETS = [['Quiet', 30], ['Balanced', 60], ['Max', 100]] as const;
/** Quick Fan tile: the next preset above the current speed, else off (30 → 60 → 100 → off). */
export const FAN_STEPS = FAN_PRESETS.map(([, speed]) => speed);
/** Quick Brightness tile cycle. */
export const BRIGHTNESS_STEPS = [25, 50, 80, 100] as const;

export const PALETTE_KEYS = ['led', 'led2', 'cheekColor', 'sparkle'] as const;
export type PaletteKey = (typeof PALETTE_KEYS)[number];
export type Palette = Record<PaletteKey, string>;
export const PALETTE_PRESETS: readonly (readonly [string, Palette])[] = [
  ['Sunset', { led: '#ffa393', led2: '#ff2b5b', cheekColor: '#ff446c', sparkle: '#f9826c' }],
  ['Ice blue', { led: '#c0f4ff', led2: '#4276ff', cheekColor: '#315bdc', sparkle: '#69edff' }],
  ['Acid lime', { led: '#f4ffad', led2: '#9ad900', cheekColor: '#60b93e', sparkle: '#e5ff58' }],
  ['Graphite', { led: '#f5f5f5', led2: '#8d8d98', cheekColor: '#686870', sparkle: '#e3e3eb' }],
];
export const PALETTE_LIMIT = 8;

/** Spiral, Plasma and Radial colour the face themselves; a colour or palette change switches them to Gradient. */
export const isRainbow = (effect: FaceEffect) => effect !== 'Gradient' && !effect.startsWith('Dual');

export type ExpressionPart = 'eyes' | 'mouth';

export interface Expression {
  eyes: EyeName;
  mouth: MouthName;
}

export const EXPRESSION_DEFAULTS: Expression = { eyes: 'Neutral', mouth: 'Neutral' };

/** Library order; the device's Eye state / Mouth state is the index in these lists. */
export const EYES = Object.keys(faceArt.eyes) as EyeName[];
export const MOUTHS = Object.keys(faceArt.mouth) as MouthName[];

/** Head orientation sample shown until a controller reports one. */
export const ORIENTATION_SAMPLE = { pitch: 12, roll: -8 };
