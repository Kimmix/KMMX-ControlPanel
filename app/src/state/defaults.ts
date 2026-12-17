import { faceArt, type EyeName, type MouthName } from '../assets/face-art';

// Mockup defaults for live device values (docs/REFERENCE.md › Controls). They reset on every launch.

export type FaceEffect = 'Gradient' | 'Spiral' | 'Plasma' | 'Radial' | 'Dual spiral' | 'Dual circle';

export interface DisplaySettings {
  displayBrightness: number;
  faceEye: number;
  faceMouth: number;
  faceNose: number;
  led: string;
  led2: string;
  effect: FaceEffect;
  thickness: number;
  speed: number;
  direction: 'Forward' | 'Reverse';
}

export const DISPLAY_DEFAULTS: DisplaySettings = {
  displayBrightness: 80,
  faceEye: 100,
  faceMouth: 100,
  faceNose: 100,
  led: '#ff446c',
  led2: '#ff446c',
  effect: 'Gradient',
  thickness: 50,
  speed: 50,
  direction: 'Forward',
};

export type ExpressionPart = 'eyes' | 'mouth';

export interface Expression {
  eyes: EyeName;
  mouth: MouthName;
}

export const EXPRESSION_DEFAULTS: Expression = { eyes: 'Neutral', mouth: 'Neutral' };

/** Library order; the device's Eye state / Mouth state is the index in these lists. */
export const EYES = Object.keys(faceArt.eyes) as EyeName[];
export const MOUTHS = Object.keys(faceArt.mouth) as MouthName[];

export const FAN_DEFAULT = 35;
/** Head orientation sample shown until a controller reports one. */
export const ORIENTATION_SAMPLE = { pitch: 12, roll: -8 };
