import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { BoopSettings } from '../../device/boop';
import { adjusted } from './boopDemo';
import s from './Boop.module.css';

const keys = ['release', 'activation', 'full'] as const;
const colors = ['#bcbcc3', 'var(--accent)', 'white'];
const y = (value: number) => 204 - value * 204 / 1023;
const rawY = (mm: number) => 204 - mm * 204 / 249;
export const HISTORY_SECONDS = 5;
export type Reading = { time: number; value: number; mm: number };

interface Props {
  settings: BoopSettings;
  readings: Reading[];
  change: (next: BoopSettings) => void;
  locked: boolean;
  mm: number;
  value: number;
  valid: boolean;
  state: string;
  active: boolean;
  learning: boolean;
  guides: boolean;
  preview: boolean;
  simulation?: { playing: boolean; mm: number };
}

export function BoopGraph({ settings, readings, change, locked, mm, value, valid, simulation, state, active, learning, guides, preview }: Props) {
  const [curveSelected, setCurve] = useState(false);
  const curve = curveSelected && !learning && !preview;
  const [rawEnabled, setRawEnabled] = useState(true);
  const showRaw = learning || (rawEnabled && !curve);
  const drag = useRef<{ id: number; index: number; start: number; value: number } | null>(null);
  const { release, activation, full, empty, touch } = settings;
  const bounds = [[0, activation - 1], [release + 1, full - 1], [activation + 1, 1022]] as const;
  const positions = [y(release), y(activation), y(full)] as const;
  // Fan out the labels when the actual lines are closer than a touch target.
  const top = Math.max(0, Math.min(positions[2], positions[1] - 40, positions[0] - 80));
  const middle = Math.max(top + 40, Math.min(positions[1], positions[0] - 40));
  const rows = [Math.max(middle + 40, positions[0]), middle, top];
  function move(i: number, next: number) {
    const [min, max] = bounds[i]!;
    if (!locked) change({ ...settings, [keys[i]!]: Math.max(min, Math.min(max, Math.round(next))) });
  }

  const now = readings.at(-1)?.time ?? 0;
  const x = (distance: number) => 1000 * (1 - distance / 249);
  const historyPath = (height: (reading: Reading) => number) => readings.map((reading, i) =>
    (i && reading.time - readings[i - 1]!.time < 800 ? 'L' : 'M') +
    (1000 - (now - reading.time) / HISTORY_SECONDS) + ' ' + height(reading)).join(' ');
  const path = curve ? `M0 204H${x(empty)}L${x(touch)} 0H1000` : historyPath(r => y(r.value));
  const rawPath = showRaw ? historyPath(r => rawY(r.mm)) : '';
  const marker = curve ? x(mm) : 1000;
  const signal = curve ? adjusted(mm, settings) : value;
  const trace = useRef<SVGPathElement>(null);
  const dot = useRef<HTMLElement>(null);
  const rawTrace = useRef<SVGPathElement>(null);
  const rawDot = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const animate = valid && !curve && !reduced && (!simulation || simulation.playing);

  useLayoutEffect(() => {
    const line = trace.current, point = dot.current;
    const distanceLine = rawTrace.current, distancePoint = rawDot.current;
    const previous = readings.at(-2);
    if (!line) return;
    const interval = previous ? now - previous.time : 0;
    // Native 30 Hz packets already arrive faster than the polling animation.
    if (!animate || !point || !previous || interval < 60 || interval >= 800) {
      line.setAttribute('d', path);
      if (point) point.style.top = y(signal) + 'px';
      distanceLine?.setAttribute('d', rawPath);
      if (distancePoint) distancePoint.style.top = rawY(mm) + 'px';
      return;
    }

    // Slide history left while drawing the newest segment up to the fixed right edge.
    // Only the SVG and marker animate. The sensor values and thresholds stay live.
    const history = path.slice(0, path.lastIndexOf('L'));
    const rawHistory = rawPath.slice(0, rawPath.lastIndexOf('L'));
    const start = performance.now();
    const duration = Math.min(interval, 260);
    let frame: number;
    function paint(time: number) {
      if (!line || !point || !previous) return;
      const progress = Math.min(1, Math.max(0, (time - start) / duration));
      const shift = (1 - progress) * interval / HISTORY_SECONDS;
      // Catch up to the sensor within 40 ms while history keeps scrolling.
      const rise = Math.min(1, progress * duration / Math.min(40, duration));
      const height = y(signal + (previous.value - signal) * (1 - rise) ** 2);
      line.setAttribute('transform', `translate(${shift} 0)`);
      line.setAttribute('d', `${history}L${1000 - shift} ${height}`);
      point.style.top = height + 'px';
      if (distanceLine && distancePoint) {
        const rawHeight = rawY(mm + (previous.mm - mm) * (1 - rise) ** 2);
        distanceLine.setAttribute('transform', `translate(${shift} 0)`);
        distanceLine.setAttribute('d', `${rawHistory}L${1000 - shift} ${rawHeight}`);
        distancePoint.style.top = rawHeight + 'px';
      }
      if (progress < 1) frame = requestAnimationFrame(paint);
    }
    paint(start);
    return () => {
      cancelAnimationFrame(frame);
      line.removeAttribute('transform');
      distanceLine?.removeAttribute('transform');
    };
  }, [animate, readings, now, path, signal, rawPath, mm]);

  return <div class={s.graph}>
    <div class={s.metrics}>
      <button disabled={curve || learning} aria-pressed={showRaw} aria-label="Show raw distance trace"
        title="Toggle raw distance trace" onClick={() => setRawEnabled(!rawEnabled)}>
        Raw distance<b>{valid ? mm + ' mm' : '—'}</b>
      </button>
      <div>{preview ? 'Preview' : 'Adjusted'}<b>{valid ? value : '—'}</b></div>
      <strong class={active && valid ? s.active : ''}>{state}</strong>
    </div>
    {simulation && <div class={s.tabs}>
      <button aria-pressed={!curve} onClick={() => setCurve(false)}>Live · {HISTORY_SECONDS} s</button>
      <button disabled={learning || preview} aria-pressed={curve} onClick={() => setCurve(true)}>Curve</button>
      <button disabled={locked} onClick={() => { simulation.playing = !simulation.playing; }}>
        {simulation.playing ? 'Pause simulation' : 'Play simulation'}
      </button>
    </div>}
    <div class={s.plot} onPointerMove={e => {
      const d = drag.current;
      if (d?.id === e.pointerId) move(d.index, d.value + (d.start - e.clientY) * 1023 / 204);
    }} onLostPointerCapture={() => { drag.current = null; }}
    onPointerDown={e => {
      if (locked || learning || drag.current || e.button !== 0) return;
      const tag = (e.target as Element).closest('[data-threshold]');
      const offset = e.clientY - e.currentTarget.getBoundingClientRect().top;
      const distance = (i: number) => Math.abs(positions[i]! - offset);
      const index = tag ? Number(tag.getAttribute('data-threshold')) : [0,1,2].sort((a,b) => distance(a) - distance(b))[0]!;
      if (!tag && distance(index) > 12) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, index, start: e.clientY, value: settings[keys[index]!] };
    }}>
      <svg viewBox="0 0 1000 204" preserveAspectRatio="none" aria-label={curve ? 'Draft distance mapping' :
        `Last ${HISTORY_SECONDS} seconds of adjusted signal` + (showRaw ? ' and raw distance' : '')}>
        <rect width="1000" height={positions[1]} fill="#ff446c12" />
        <rect width="1000" height={positions[2]} fill="#ff446c20" />
        {positions.map((p,i) => <g key={i}>
          <path d={`M0 ${p}H1000`} stroke={colors[i]} stroke-dasharray={['2 4','none','8 5'][i]} vector-effect="non-scaling-stroke" />
          <rect y={p-12} width="1000" height="24" fill="transparent" class={s.hit} />
        </g>)}
        {guides && showRaw && [empty,touch].map(distance => <path key={distance} d={`M0 ${rawY(distance)}H1000`}
          stroke="var(--raw)" stroke-dasharray="5 5" vector-effect="non-scaling-stroke" pointer-events="none" />)}
        {showRaw && <path ref={rawTrace} d={rawPath} stroke="var(--raw)" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" pointer-events="none" />}
        <path ref={trace} d={path} stroke="white" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" pointer-events="none" />
      </svg>
      {showRaw && <>
        <span class={s.rawMax}>249 mm</span><span class={s.rawMin}>0 mm</span>
        {valid && <i ref={rawDot} class={s.rawDot} style={{ top: rawY(mm) + 'px' }} />}
      </>}
      {valid && <i ref={dot} class={s.dot} style={{ left: marker / 10 + '%', top: y(signal) + 'px' }} />}
      <svg class={s.links} width="18" height="204">
        {positions.map((p,i) => <line key={i} x1="0" x2="18" y1={p} y2={rows[i]} stroke={colors[i]} />)}
      </svg>
      {keys.map((key,i) => {
        const [min,max] = bounds[i]!, current = settings[key];
        return <button key={key} class={s.handle} data-threshold={i} role="slider" aria-orientation="vertical"
          aria-label={['Release','Activation','Full boop'][i]} aria-valuemin={min} aria-valuemax={max}
          aria-valuenow={current} disabled={locked || learning} style={{ top: rows[i] + 'px', background: colors[i] }}
          onKeyDown={e => {
            const steps: Record<string,number> = { ArrowUp:1, ArrowRight:1, ArrowDown:-1, ArrowLeft:-1,
              PageUp:10, PageDown:-10, Home:min-current, End:max-current };
            if (Object.hasOwn(steps,e.key)) {
              e.preventDefault();
              move(i,current + steps[e.key]!);
            }
          }}>↕ <span>{['Release','Activate','Full'][i]}</span><b>{current}</b></button>;
      })}
    </div>
    <div class={s.axis}><span>{curve ? '249 mm' :  `−${HISTORY_SECONDS} s`}</span><span>{curve ? '0 mm' : 'Now'}</span></div>
    <p>{learning ? 'Aim for 8 consistent boops. You can finish after 5 stable boops.' : 'Drag a line or label up or down.'}
      {curve && ' Curve shows the draft distance mapping.'}</p>
    {simulation && <label class={s.sim}>Clear<input type="range" dir="rtl" min="0" max="249" disabled={locked}
      aria-label="Simulated distance" value={mm} onInput={e => {
        simulation.playing = false;
        simulation.mm = e.currentTarget.valueAsNumber;
      }} />Touch</label>}
  </div>;
}
