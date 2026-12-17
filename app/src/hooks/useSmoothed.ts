import { useEffect, useRef, useState } from 'preact/hooks';
import { useReducedMotion } from './useReducedMotion';

const RISE_MS = 25;
const FALL_MS = 90;

/** One frame of 1.0's meter easing: quick to rise, slower to fall, snapping when within 0.05. */
export function easeToward(value: number, target: number, elapsed: number): number {
  const next = value + (target - value) * (1 - Math.exp(-elapsed / (target > value ? RISE_MS : FALL_MS)));
  return Math.abs(target - next) < 0.05 ? target : next;
}

/**
 * Eases each value toward its latest reading on every animation frame (1.0's lip sync meters), so readings that
 * arrive in steps move smoothly. Local to the component; with reduced motion the readings show as they come.
 */
export function useSmoothed(targets: readonly number[]): readonly number[] {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(targets);
  const live = useRef({ shown: targets, targets, time: 0, frame: 0 });
  live.current.targets = targets;
  const key = targets.join(',');

  useEffect(() => {
    const s = live.current;
    if (reduced) {
      cancelAnimationFrame(s.frame);
      s.frame = 0;
      s.shown = s.targets;
      setShown(s.targets);
      return;
    }
    if (s.frame) return;
    const step = (now: number) => {
      const elapsed = s.time ? now - s.time : 0;
      s.time = now;
      s.shown = s.targets.map((target, i) => easeToward(s.shown[i] ?? target, target, elapsed));
      setShown(s.shown);
      const moving = s.shown.some((value, i) => value !== s.targets[i]);
      s.frame = moving ? requestAnimationFrame(step) : 0;
      if (!moving) s.time = 0;
    };
    s.frame = requestAnimationFrame(step);
  }, [key, reduced]);

  useEffect(() => () => cancelAnimationFrame(live.current.frame), []);
  return reduced ? targets : shown;
}
