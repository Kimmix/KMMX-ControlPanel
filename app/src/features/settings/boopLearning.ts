import type { BoopSettings } from '../../device/boop';

type Cycle = { empty: number; touch: number };
export const TARGET = 8;
const MIN_CYCLES = 5;
const MIN_TRAVEL = 10;
const median = (values: number[]) => {
  const sorted = [...values].sort((a,b) => a-b);
  const half = Math.floor(sorted.length / 2);
  return (sorted[half]! + sorted[sorted.length - 1 - half]!) / 2;
};

function spread(values: number[]) {
  const center = median(values);
  const mad = median(values.map(v => Math.abs(v - center)));
  return { center, mad, accepts: (v: number) => Math.abs(v - center) <= Math.max(4, 3 * 1.4826 * mad) };
}

// Give every complete gesture one vote, regardless of how long it was held.
function summarize(cycles: Cycle[]) {
  const empty = spread(cycles.map(c => c.empty));
  const touch = spread(cycles.map(c => c.touch));
  const used = cycles.filter(c => empty.accepts(c.empty) && touch.accepts(c.touch));
  if (!used.length) return { accepted: 0, stable: false, settings: undefined };
  const rest = spread(used.map(c => c.empty)), press = spread(used.map(c => c.touch));
  const high = Math.round(rest.center), low = Math.round(press.center);
  const span = high - low;
  const stable = used.length >= MIN_CYCLES && used.length >= cycles.length * .7 &&
    span >= MIN_TRAVEL && Math.max(rest.mad, press.mad) <= Math.max(2, span * .10);
  // Allow for jitter at each endpoint and keep a separate release band.
  const release = Math.min(250, Math.max(60, Math.ceil(1022 * (2 * rest.mad + 1) / span)));
  const activation = release + 100;
  const full = Math.max(650, Math.min(960, 1022 - Math.ceil(1022 * (2 * press.mad + 1) / span)));
  return { accepted: used.length, stable, settings: { empty: high, touch: low, release, activation, full } };
}

export class BoopLearner {
  private recent: number[] = [];
  private rest: number[] = [];
  private last = -Infinity;
  private down?: { start: number; empty: number; closest: number; returned?: number };
  private cycles: Cycle[] = [];
  private incomplete = 0;
  result?: ReturnType<typeof summarize>;

  get accepted() { return this.result?.accepted ?? 0; }
  get ignored() { return this.incomplete + this.cycles.length - this.accepted; }
  get ready() { return this.result?.stable && this.accepted >= TARGET; }
  get hint() {
    if (this.rest.length < 4) return 'Keep the visor clear for a moment.';
    if (this.down) return 'Move your finger fully away.';
    if (this.cycles.length >= TARGET && !this.result?.stable) return 'Try slower, consistent touches. Clear the visor between boops.';
    return 'Touch the nose, then move away. Repeat at a steady pace.';
  }

  interrupt() {
    if (this.down) this.incomplete++;
    this.recent = [];
    this.rest = [];
    this.down = undefined;
  }

  add(mm: number, time: number) {
    if (time - this.last > 300) this.interrupt();
    if (time - this.last < 15) return; // Ignore packets delivered in a burst.
    this.last = time;
    if (mm < 0 || mm > 249) return this.interrupt();
    this.recent.push(mm);
    if (this.recent.length < 3) return;
    const distance = median(this.recent);
    this.recent.shift();
    if (!this.down) {
      const empty = this.rest.length ? median(this.rest) : distance;
      if (this.rest.length >= 4 && empty - distance >= MIN_TRAVEL) {
        this.down = { start: time, empty, closest: distance };
      } else {
        if (this.rest.length >= 4 && distance < empty - 3) return;
        this.rest.push(distance);
        if (this.rest.length > 9) this.rest.shift();
      }
      return;
    }
    const cycle = this.down;
    if (time - cycle.start > 5000) return this.interrupt();
    cycle.closest = Math.min(cycle.closest, distance);
    const tolerance = Math.max(3, (cycle.empty - cycle.closest) * .18);
    if (distance < cycle.empty - tolerance) {
      cycle.returned = undefined;
      return;
    }
    cycle.returned ??= time;
    if (time - cycle.returned < 90) return;
    this.down = undefined;
    if (cycle.returned - cycle.start < 90) {
      this.incomplete++;
      return;
    }
    this.cycles.push({ empty: cycle.empty, touch: cycle.closest });
    // Limit the influence of inconsistent early attempts.
    if (this.cycles.length > 16) this.cycles.shift();
    this.result = summarize(this.cycles);
    this.rest = [cycle.empty, cycle.empty, distance, distance];
  }
}

// Match the calibrated integer mapping in VisorSettings::mapDistance.
export function previewSignal(mm: number, settings: BoopSettings) {
  if (mm >= settings.empty) return 0;
  if (mm <= settings.touch) return mm + 5 <= settings.touch ? 1023 : 1022;
  return Math.floor(1022 * (settings.empty - mm) / (settings.empty - settings.touch));
}

export function previewReadings<T extends { time: number; mm: number; value: number }>(readings: T[], settings: BoopSettings) {
  const window: number[] = [];
  let active = false;
  let clearSince: number | undefined;
  const points = readings.map((point, i) => {
    if (i && point.time - readings[i-1]!.time >= 300) {
      window.length = 0;
      active = false;
      clearSince = undefined;
    }
    window.push(point.mm);
    if (window.length > 5) window.shift();
    const value = previewSignal(Math.floor(median(window)), settings);
    if (value > settings.activation) active = true;
    if (value <= settings.release) {
      clearSince ??= point.time;
      if (point.time - clearSince >= 100) active = false;
    } else clearSince = undefined;
    return { ...point, value };
  });
  return { points, active };
}
