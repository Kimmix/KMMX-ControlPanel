import { faceArt, NOSE_PATH, type FacePart } from '../../assets/face-art';
import type { ReactionName } from '../../device/types';
import type { DisplaySettings, Expression } from '../../state/defaults';

// Face preview renderer (docs/REFERENCE.md › Preview): rasterise the expression at LED resolution,
// then draw a dot per LED, lit where the mask covers it. Ported from drawFace() in the mockup.

export interface FaceFrame {
  expression: Expression;
  display: DisplaySettings;
  /** Firmware supports face sizes; without it every part draws at 100%. */
  faceSize: boolean;
  /** Slot machine digits, or null for the face. */
  reels: string | null;
  /** Animation time in ms (0 for a still frame). */
  time: number;
  /** A reaction on the face: hearts swaps the eye, blink squashes it. */
  reaction?: ReactionName | null;
}

const ACCENT = [0xff, 0x44, 0x6c];
let sample: HTMLCanvasElement | null = null;
let nose: Path2D | null = null;

const rgb = (shade: string) => (shade.slice(1).match(/../g) ?? []).map(hex => parseInt(hex, 16));
const box = (part: FacePart) => part.box.split(' ').map(Number) as [number, number, number, number];

/** Whether the effect changes over time, so the preview needs a frame loop. */
export function isAnimated(display: DisplaySettings): boolean {
  return display.effect !== 'Gradient' && (!display.effect.startsWith('Dual') || display.speed > 0);
}

export function drawFace(canvas: HTMLCanvasElement, frame: FaceFrame): void {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const screen = canvas.getContext('2d');
  if (!width || !height || !screen) return;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const pitch = Math.min(width / 108, Math.max(1.5, (height - 78) / 52));
  const cols = 2 * Math.ceil(width / pitch / 2);
  const rows = 2 * Math.ceil(height / pitch / 2);
  sample ??= document.createElement('canvas');
  sample.width = cols;
  sample.height = rows;
  const mask = sample.getContext('2d', { willReadFrequently: true });
  if (!mask) return;
  mask.translate(cols / 2, rows / 2);
  mask.fillStyle = 'white';
  if (frame.reels !== null) {
    mask.font = 'bold 36px monospace';
    mask.textAlign = 'center';
    mask.fillText(frame.reels, 0, 13);
  } else {
    drawMask(mask, frame);
  }

  const pixels = mask.getImageData(0, 0, cols, rows).data;
  const { displayBrightness, led, led2, effect, direction, speed, thickness } = frame.display;
  const power = Math.sqrt(displayBrightness / 100);
  const first = rgb(led), second = rgb(led2);
  const dual = effect.startsWith('Dual');
  const phase = frame.time / 1200 * (dual ? speed / 50 * (direction === 'Reverse' ? -1 : 1) : 1);
  const swirl = effect === 'Spiral' || effect === 'Plasma' || effect === 'Radial';
  const litDots = new Map<string, Path2D>();
  const background = new Path2D();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const lit = (pixels[(y * cols + x) * 4 + 3] ?? 0) >= 105;
      const cx = width / 2 + (x - cols / 2 + .5) * pitch;
      const cy = height / 2 + (y - rows / 2 + .5) * pitch;
      const r = pitch * (lit ? .393 : .18);
      let path = background;
      if (lit) {
        const dx = (x - cols / 2) / cols, dy = (y - rows / 2) / cols;
        const angle = Math.atan2(dy, dx), radius = Math.hypot(dx, dy);
        let mix = 0;
        switch (effect) {
          case 'Gradient': mix = y / (rows - 1); break;
          case 'Spiral': mix = (1 + Math.sin(angle + radius * 21 - phase)) / 2; break;
          case 'Plasma': mix = .5 + .24 * (Math.sin(dx * 28 + phase) + Math.sin(dy * 31 - phase)); break;
          case 'Radial': mix = (1 + Math.sin(radius * 33 - phase)) / 2; break;
          case 'Dual spiral': mix = Math.sin(angle * 2 + radius * 25 - phase) > 1 - 2 * thickness / 100 ? 1 : 0; break;
          case 'Dual circle': mix = Math.sin(radius * 36 - phase) > 1 - 2 * thickness / 100 ? 1 : 0; break;
        }
        const color = swirl ? first.map((value, i) => Math.round((value + (ACCENT[(i + 1) % 3] ?? 0)) * .5)) : second;
        mix = Math.round(mix * 24) / 24;
        const shade = 'rgb(' + first.map((value, i) => Math.round(value + ((color[i] ?? 0) - value) * mix)).join(',') + ')';
        path = litDots.get(shade) ?? new Path2D();
        litDots.set(shade, path);
      }
      path.moveTo(cx + r, cy);
      path.arc(cx, cy, r, 0, 2 * Math.PI);
    }
  }
  screen.setTransform(ratio, 0, 0, ratio, 0, 0);
  screen.clearRect(0, 0, width, height);
  screen.fillStyle = '#ffffff1a';
  screen.fill(background);
  screen.globalAlpha = power;
  for (const [shade, path] of litDots) {
    screen.fillStyle = shade;
    screen.fill(path);
  }
  screen.globalAlpha = 1;
}

/** Eye, nose and half mouth of one suit panel, in the mask's LED units. */
function drawMask(mask: CanvasRenderingContext2D, { expression, display, faceSize, reaction }: FaceFrame) {
  // Align the eye with the left edge of the half-mouth.
  mask.scale(1.7, 1.45);
  mask.translate(-25, -17);
  // Face size: each part grows about its own centre.
  const size = (key: 'faceEye' | 'faceMouth' | 'faceNose') => (faceSize ? display[key] / 100 : 1);
  const grow = ([x, y, w, h]: readonly number[], scale: number) => {
    mask.translate((x ?? 0) + (w ?? 0) / 2, (y ?? 0) + (h ?? 0) / 2);
    mask.scale(scale, scale);
    mask.translate(-(x ?? 0) - (w ?? 0) / 2, -(y ?? 0) - (h ?? 0) / 2);
  };
  mask.save();
  mask.translate(0, 2);
  const eye = faceArt.eyes[reaction === 'hearts' ? 'Heart' : expression.eyes];
  grow(box(eye), size('faceEye'));
  if (reaction === 'blink') {
    // Squash the eye to 12% about its vertical centre.
    const [, top, , tall] = box(eye);
    mask.translate(0, top + tall / 2);
    mask.scale(1, .12);
    mask.translate(0, -top - tall / 2);
  }
  mask.fill(new Path2D(eye.d));
  mask.restore();
  mask.translate(0, 19);
  mask.save();
  // The firmware places the nose at (56,10) and the mouth at (14,18).
  mask.translate(42, -8);
  grow([0, 0, 508 / 64, 319 / 64], size('faceNose'));
  mask.scale(1 / 64, 1 / 64);
  nose ??= new Path2D(NOSE_PATH);
  mask.fill(nose);
  mask.restore();
  const mouth = faceArt.mouth[expression.mouth];
  grow(box(mouth), size('faceMouth'));
  mask.fill(new Path2D(mouth.d));
}
