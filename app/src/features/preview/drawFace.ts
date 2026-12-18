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

interface LitDot { cx: number; cy: number; y: number; dx: number; dy: number; angle: number; radius: number }
interface Layout { key: string; rows: number; r: number; background: HTMLCanvasElement; lit: LitDot[] }

/** Per canvas: where the dots are and which are lit. Only the colours change between animation frames. */
const layouts = new WeakMap<HTMLCanvasElement, Layout>();

/** Rasterise the mask at LED resolution (a pixel readback, so only when the face, size or canvas changes). */
function layoutFor(width: number, height: number, ratio: number, frame: FaceFrame): Layout | null {
  const pitch = Math.min(width / 108, Math.max(1.5, (height - 78) / 52));
  const cols = 2 * Math.ceil(width / pitch / 2);
  const rows = 2 * Math.ceil(height / pitch / 2);
  sample ??= document.createElement('canvas');
  sample.width = cols;
  sample.height = rows;
  const mask = sample.getContext('2d', { willReadFrequently: true });
  if (!mask) return null;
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
  const background = new Path2D();
  const lit: LitDot[] = [];
  const dim = pitch * .18;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const cx = width / 2 + (x - cols / 2 + .5) * pitch;
      const cy = height / 2 + (y - rows / 2 + .5) * pitch;
      if ((pixels[(y * cols + x) * 4 + 3] ?? 0) >= 105) {
        const dx = (x - cols / 2) / cols, dy = (y - rows / 2) / cols;
        lit.push({ cx, cy, y, dx, dy, angle: Math.atan2(dy, dx), radius: Math.hypot(dx, dy) });
      } else {
        background.moveTo(cx + dim, cy);
        background.arc(cx, cy, dim, 0, 2 * Math.PI);
      }
    }
  }
  // The unlit dots never change: draw them once, then each frame copies the image.
  const image = document.createElement('canvas');
  image.width = Math.round(width * ratio);
  image.height = Math.round(height * ratio);
  const g = image.getContext('2d');
  if (!g) return null;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.fillStyle = '#ffffff1a';
  g.fill(background);
  return { key: '', rows, r: pitch * .393, background: image, lit };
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
  const { expression, display, faceSize, reels, reaction } = frame;
  const key = JSON.stringify([width, height, ratio, expression, display.faceEye, display.faceMouth, display.faceNose, faceSize, reels, reaction]);
  let layout = layouts.get(canvas);
  if (layout?.key !== key) {
    layout = layoutFor(width, height, ratio, frame) ?? undefined;
    if (!layout) return;
    layout.key = key;
    layouts.set(canvas, layout);
  }

  const { displayBrightness, led, led2, effect, direction, speed, thickness } = display;
  const power = Math.sqrt(displayBrightness / 100);
  const first = rgb(led), second = rgb(led2);
  const dual = effect.startsWith('Dual');
  const phase = frame.time / 1200 * (dual ? speed / 50 * (direction === 'Reverse' ? -1 : 1) : 1);
  const swirl = effect === 'Spiral' || effect === 'Plasma' || effect === 'Radial';
  const color = swirl ? first.map((value, i) => Math.round((value + (ACCENT[(i + 1) % 3] ?? 0)) * .5)) : second;
  const litDots = new Map<number, Path2D>();
  const { rows, r } = layout;
  for (const { cx, cy, y, dx, dy, angle, radius } of layout.lit) {
    let mix = 0;
    switch (effect) {
      case 'Gradient': mix = y / (rows - 1); break;
      case 'Spiral': mix = (1 + Math.sin(angle + radius * 21 - phase)) / 2; break;
      case 'Plasma': mix = .5 + .24 * (Math.sin(dx * 28 + phase) + Math.sin(dy * 31 - phase)); break;
      case 'Radial': mix = (1 + Math.sin(radius * 33 - phase)) / 2; break;
      case 'Dual spiral': mix = Math.sin(angle * 2 + radius * 25 - phase) > 1 - 2 * thickness / 100 ? 1 : 0; break;
      case 'Dual circle': mix = Math.sin(radius * 36 - phase) > 1 - 2 * thickness / 100 ? 1 : 0; break;
    }
    // 25 shades: one path each, filled once.
    const step = Math.round(mix * 24);
    let path = litDots.get(step);
    if (!path) litDots.set(step, path = new Path2D());
    path.moveTo(cx + r, cy);
    path.arc(cx, cy, r, 0, 2 * Math.PI);
  }
  screen.setTransform(1, 0, 0, 1, 0, 0);
  screen.clearRect(0, 0, canvas.width, canvas.height);
  screen.drawImage(layout.background, 0, 0);
  screen.setTransform(ratio, 0, 0, ratio, 0, 0);
  screen.globalAlpha = power;
  for (const [step, path] of litDots) {
    screen.fillStyle = 'rgb(' + first.map((value, i) => Math.round(value + ((color[i] ?? 0) - value) * step / 24)).join(',') + ')';
    screen.fill(path);
  }
  screen.globalAlpha = 1;
}

/** Eye, nose and half mouth of one suit panel, in the mask's LED units. */
function drawMask(mask: CanvasRenderingContext2D, { expression, display, faceSize, reaction }: FaceFrame) {
  // Align the eye with the left edge of the half-mouth.
  mask.scale(1.7, 1.45);
  mask.translate(-25, -17);
  // Face size, as the firmware applies it (FaceMotion placeOnHead): the eye about its centre, the mouth and nose
  // about the seam (the right edge here, where the halves mirror) at their middle row, so the halves stay joined.
  const size = (key: 'faceEye' | 'faceMouth' | 'faceNose') => (faceSize ? display[key] / 100 : 1);
  const grow = (x: number, y: number, scale: number) => {
    mask.translate(x, y);
    mask.scale(scale, scale);
    mask.translate(-x, -y);
  };
  mask.save();
  mask.translate(0, 2);
  const eyeName = reaction === 'hearts' ? 'Heart' : expression.eyes;
  const eye = faceArt.eyes[eyeName];
  const [ex, ey, ew, eh] = box(eye);
  // The heart and googly eyes keep their size on the suit.
  if (eyeName !== 'Heart' && eyeName !== 'Googly') grow(ex + ew / 2, ey + eh / 2, size('faceEye'));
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
  // From here on, units are the firmware's mouth canvas (50×14, seam at x 50): the nose at (56,10), the mouth at (14,18).
  mask.translate(42, -8);
  grow(8, 2.5, size('faceNose'));
  mask.scale(1 / 64, 1 / 64);
  nose ??= new Path2D(NOSE_PATH);
  mask.fill(nose);
  mask.restore();
  const mouth = faceArt.mouth[expression.mouth];
  grow(50, 7, size('faceMouth'));
  mask.fill(new Path2D(mouth.d));
}
