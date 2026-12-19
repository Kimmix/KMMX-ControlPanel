import type { BoopAccess, BoopSettings } from '../../device/boop';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';

export function adjusted(mm: number, settings: BoopSettings) {
  return Math.max(0, Math.min(1023, Math.round(1023 * (settings.empty - mm) / (settings.empty - settings.touch))));
}

// One cycle includes light pressure, a full press and a short tap.
const frames: [number, number][] = [[0,132],[15,130],[21,108],[34,108],[39,81],[52,81],[60,132],[72,130],[78,96],[82,96],[88,131],[100,132]];
function sample(t: number) {
  const i = frames.findIndex(([time]) => time > t);
  const [start, from] = frames[i - 1]!, [end, to] = frames[i]!;
  const mix = (1 - Math.cos(Math.PI * (t - start) / (end - start))) / 2;
  return Math.round(from + (to - from) * mix + Math.sin(t * 4.6));
}

// Randomize two complete gestures per run so the learner sees both extremes.
// Keep the first two touches typical to establish a baseline.
function trainingSequence() {
  const deep = 2 + Math.floor(Math.random() * 2);
  const shallow = 6 + Math.floor(Math.random() * 2);
  const profile = [0,0,0,0,0,0,.3,.75,.98,1,.96,.52,0,0];
  let tick = 0;
  let depth = 50;
  return () => {
    const phase = tick % profile.length;
    const cycle = Math.floor(tick / profile.length);
    if (phase === 0) {
      depth = cycle === deep ? 85 + Math.random() * 20
        : cycle === shallow ? 20 + Math.random() * 8 : 50;
    }
    return Math.round(132 - depth * profile[phase]! + Math.sin(++tick));
  };
}

export function createBoopDemo() {
  let saved = { empty: 122, touch: 85, release: 80, activation: 150, full: 900 };
  let settings = saved, dirty = false, tick = 0;
  let training: (() => number) | undefined;
  const simulation = {
    playing: !prefersReducedMotion(), mm: 132,
    set training(enabled: boolean) { training = enabled ? trainingSequence() : undefined; },
  };
  const access: BoopAccess = async command => {
    let median = 0;
    if (command === 'empty' || command === 'touch') {
      simulation.playing = false;
      simulation.mm = median = command === 'empty' ? 122 : 85;
      await new Promise(resolve => setTimeout(resolve, 2000));
    } else if (command === 'save') {
      saved = settings;
      dirty = false;
    } else if (command === 'reset') {
      settings = saved;
      dirty = false;
    } else if (command) {
      settings = command;
      dirty = true;
    } else if (simulation.playing) {
      simulation.mm = training ? training() : sample(tick++ % 100);
    }
    const mm = simulation.mm;
    return { settings, mm, proximity: adjusted(mm, settings), dirty, median,
      calibrated: true, status: 1, error: 0, result: 0, age: 0 };
  };
  return { access, simulation };
}
