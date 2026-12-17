import { prefersReducedMotion } from '../hooks/useReducedMotion';

// Coarse sparkle dissolve (docs/REFERENCE.md › Animations): 14px dots light in a fixed random order over
// 4 steps, then fill in. One canvas tile per step, 12×12 cells, lining up with the .dotmask dot grid.

let frames: Keyframe[] | null = null;

function sparkleFrames(): Keyframe[] {
  if (frames) return frames;
  const n = 12, cell = 14, steps = 4;
  const order = Array.from({ length: n * n }, () => Math.random());
  frames = Array.from({ length: steps + 1 }, (_, k) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n * cell;
    const g = canvas.getContext('2d');
    order.forEach((t, i) => { if (t < k / steps) g?.fillRect(i % n * cell, Math.floor(i / n) * cell, cell, cell); });
    return { '--sweep': 'url(' + canvas.toDataURL() + ')', '--r': k < steps ? '5px' : '10px' } as Keyframe;
  });
  return frames;
}

/** Resolves true once el has fully appeared (or, reversed, vanished); false if a newer dissolve replaced it. */
export function dissolve(el: HTMLElement, reverse = false, time = 150): Promise<boolean> {
  el.getAnimations().forEach(animation => animation.cancel());
  if (prefersReducedMotion()) return Promise.resolve(true);
  el.classList.add('dotmask');
  const animation = el.animate(sparkleFrames(), { duration: reverse ? time * .75 : time, direction: reverse ? 'reverse' : 'normal', fill: 'forwards' });
  return animation.finished.then(() => { el.classList.remove('dotmask'); animation.cancel(); return true; }, () => false);
}
