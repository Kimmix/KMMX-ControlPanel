import type { SVGAttributes, TargetedPointerEvent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { DotIcon } from '../../components/ui/DotIcon';
import { SlideToggle } from '../../components/ui/SlideToggle';
import { MIC_SAMPLE_MS } from '../../device/simulator';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { easeToward, useSmoothed } from '../../hooks/useSmoothed';
import { useSession } from '../../state/context';
import { formatRange, OPTION_ICONS, RANGES, RESPONSES, VISEMES, type Viseme } from '../../state/defaults';
import { gaugeScale, micScale, micStats, SUIT_SAMPLE_MS } from '../../state/lipSync';
import { Card, RangeInput, SettingSlider, SettingSwitch, Stats } from './controls';
import s from './Settings.module.css';

// Lip sync (docs/REFERENCE.md › Lip sync): status, the microphone level with its noise gate, mouth-shape
// scores with their sensitivities, and tuning. Demo: the mockup's sample run. A real suit: the suit's own
// microphone, reported by the controller (viseme status and scores); the browser's microphone is never used.

const GATE_MIN = RANGES.gate.min;
const GATE_MAX = RANGES.gate.max;
/** History dots: one column per reading, 5 apart, y = 110 − 88·v/scale. The live edge stands at x 341, the newest reading lands at 336. */
const barY = (value: number, scale: number) => 110 - 88 * Math.min(value, scale) / scale;
/** Shape history (1.0): the last two seconds, each reading held 150 ms until the next one. */
const SHAPE_WINDOW_MS = 2000;
const SHAPE_HOLD_MS = 150;

/** Level readout, eased toward each reading (1.0's meter). */
function SmoothReading({ value, decimals }: { value: number; decimals: number }) {
  const [shown = value] = useSmoothed([value]);
  return <output aria-live="off">{shown.toFixed(decimals)}</output>;
}

/** The gauge's fill, eased toward each reading. */
function MeterFill({ level, scale }: { level: number; scale: number }) {
  const [shown = level] = useSmoothed([level]);
  return <span class={s.fill} style={{ '--level': Math.min(100, shown / scale * 100) + '%' }} />;
}

/**
 * 1.0's shape history: a strip of the last two seconds, one segment per run of the same mouth shape, sliding left.
 * Drawn straight into the DOM each frame (no re-renders); a new reading (`samples` changes) extends or starts a run.
 */
function ShapeHistory({ shape, samples }: { shape: Viseme | null; samples: readonly number[] }) {
  const strip = useRef<HTMLDivElement>(null);
  const live = useRef({ runs: [] as { shape: Viseme | null; at: number; end: number }[], frame: 0 });

  useEffect(() => {
    const s = live.current;
    const at = performance.now();
    const prev = s.runs.at(-1);
    if (prev && prev.shape === shape && prev.end >= at) prev.end = at + SHAPE_HOLD_MS;
    else {
      if (prev) prev.end = Math.min(prev.end, at);
      s.runs.push({ shape, at, end: at + SHAPE_HOLD_MS });
    }
    const draw = (now: number) => {
      const el = strip.current;
      const start = now - SHAPE_WINDOW_MS;
      s.runs = s.runs.filter(run => run.end > start);
      const shown = s.runs.filter(run => run.shape);
      if (el) {
        while (el.childElementCount > shown.length) el.lastElementChild!.remove();
        const stripWidth = el.clientWidth;
        shown.forEach((run, i) => {
          const segment = (el.children[i] ?? el.appendChild(document.createElement('span'))) as HTMLElement;
          const left = Math.max(run.at, start);
          const width = Math.max(0, Math.min(run.end, now) - left) / SHAPE_WINDOW_MS;
          segment.style.left = (left - start) / SHAPE_WINDOW_MS * 100 + '%';
          segment.style.width = width * 100 + '%';
          const label = width * stripWidth >= 20 ? run.shape! : '';
          if (segment.textContent !== label) segment.textContent = label;
        });
        el.setAttribute('aria-label', shown.map(run => run.shape).join(', ') || 'No recent shapes');
      }
      s.frame = s.runs.length && el ? requestAnimationFrame(draw) : 0;
    };
    if (!s.frame) s.frame = requestAnimationFrame(draw);
  }, [samples]);

  useEffect(() => () => cancelAnimationFrame(live.current.frame), []);
  return <div ref={strip} class={s.shapes} role="img" aria-label="No recent shapes" />;
}

type HistoryHandlers = Pick<SVGAttributes<SVGSVGElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'>;

/**
 * The microphone history, scrolling smoothly: one evenly spaced column per reading, sliding left every frame on a
 * clock that follows the readings, so the row glides instead of stepping. The clock runs at real time, speeds up while
 * readings arrive faster than expected (a Bluetooth burst, or the extra reading the suit sends when its gate opens or
 * closes) and stops half an interval past where the next reading lands, so a late reading or a pause never jumps the
 * row. The right edge is live: it eases toward the newest reading as the gauge does and turns white the moment it
 * crosses the gate. Drawn straight into the DOM each frame, no re-renders.
 */
function MicHistory({ samples, gate, scale, interval, handlers }: { samples: readonly number[]; gate: number; scale: number; interval: number; handlers: HistoryHandlers }) {
  const grey = useRef<SVGPathElement>(null);
  const white = useRef<SVGPathElement>(null);
  const reduced = useReducedMotion();
  const live = useRef({
    cols: [] as { at: number; level: number }[], seen: null as readonly number[] | null,
    clock: 0, newest: 0, time: 0, edge: Number.NaN, frame: 0,
    gate, scale, interval, reduced, level: samples.at(-1) ?? 0,
  });
  Object.assign(live.current, { gate, scale, interval, reduced, level: samples.at(-1) ?? 0 });

  const kick = () => {
    const s = live.current;
    if (s.frame) return;
    const step = (now: number) => {
      const elapsed = s.time ? now - s.time : 0;
      s.time = now;
      const stop = s.newest + s.interval * 1.5;
      const behind = Math.max(0, s.newest - s.clock) / s.interval;
      s.clock = s.reduced ? s.newest : Math.min(stop, s.clock + elapsed * (1 + behind));
      s.edge = s.reduced || Number.isNaN(s.edge) ? s.level : easeToward(s.edge, s.level, elapsed);
      const greyPath: string[] = [];
      const whitePath: string[] = [];
      const column = (x: number, level: number) => {
        const d = `M${x.toFixed(2)} 110V${barY(level, s.scale).toFixed(2)}`;
        greyPath.push(d);
        if (level >= s.gate) whitePath.push(d);
      };
      s.cols = s.cols.filter(col => 336 - (s.clock - col.at) / s.interval * 5 > 16);
      for (const col of s.cols) column(336 - (s.clock - col.at) / s.interval * 5, col.level);
      column(341, s.edge);
      grey.current?.setAttribute('d', greyPath.join(''));
      white.current?.setAttribute('d', whitePath.join(''));
      const moving = !s.reduced && (s.clock < stop || s.edge !== s.level);
      s.frame = moving ? requestAnimationFrame(step) : 0;
      if (!moving) s.time = 0;
    };
    s.frame = requestAnimationFrame(step);
  };

  useLayoutEffect(() => {
    const s = live.current;
    if (!s.seen) {
      // The readings held before this page opened, spaced one interval apart, ending now.
      s.cols = samples.map((level, i) => ({ at: (i - samples.length + 1) * s.interval, level }));
      s.clock = s.newest = 0;
    } else if (samples !== s.seen) {
      // The newest column never starts right of the live edge: a burst moves the clock up to it.
      const at = s.newest + s.interval;
      s.cols.push({ at, level: samples.at(-1) ?? 0 });
      s.newest = at;
      s.clock = Math.max(s.clock, at - s.interval);
    }
    s.seen = samples;
    kick();
  }, [samples]);
  useEffect(kick, [gate, scale, reduced]);
  useEffect(() => () => cancelAnimationFrame(live.current.frame), []);

  return (
    <svg class={s.history} viewBox="0 0 368 116" role="img" aria-label="Microphone history and noise gate activity" {...handlers}>
      {/* Only the oldest readings fade: new ones land at the right edge and show at once. */}
      <g style="mask-origin:view-box;mask-image:linear-gradient(to right, transparent 6%, black 18%)">
        <g stroke-linecap="round" stroke-width="3.3" stroke-dasharray=".01 5">
          <path ref={grey} stroke="#56565e" />
          <path ref={white} stroke="white" />
        </g>
      </g>
      <path d={`M21 ${barY(gate, scale)}H347`} stroke="var(--accent)" stroke-width="2" />
      <path transform={`translate(352 ${barY(gate, scale)})`} d="M0 0L6 -3.5V3.5Z" fill="var(--accent)" />
      <text x="347" y="12" text-anchor="end" fill="#77777f" font-size="10" aria-hidden="true">{scale}</text>
    </svg>
  );
}

/** A mouth-shape score bar (0–100, full at 50), eased toward each reading. */
function ScoreFill({ score }: { score: number }) {
  const [shown = score] = useSmoothed([score]);
  return <i style={{ width: Math.min(100, shown * 2) + '%' }} />;
}

export function LipPanel({ visible }: { visible: boolean }) {
  const session = useSession();
  const { connected, writeError } = session.connection.value;
  const lip = session.settings.value.lip;
  const samples = session.micSamples.value;
  const level = session.micLevel.value;
  const scores = session.scores.value;
  const ranked = session.ranked.value;
  const shape = session.mouthShape.value;
  const playing = session.micPlaying.value;
  /** Demo only: the sample run, unless this device's own microphone stands in for the suit's. */
  const sample = session.demo && !session.localSensors.value.mic;
  const [editing, setEditing] = useState(false);
  const off = !lip.lipEnabled;
  const open = level >= lip.gate;
  const stats = micStats(samples);
  // 1.0's gauge: a fixed top from the noise gate only, so the bar's feel doesn't change with the readings.
  const gauge = gaugeScale(lip.gate);
  // The history's scale follows the readings and the gate, but holds still while the marker is dragged so it doesn't run away.
  const dragScale = useRef<number | null>(null);
  const scale = dragScale.current ?? micScale([...samples, level], lip.gate);

  // The sample run only plays while this page shows.
  useEffect(() => { session.setView({ lipPage: visible }); }, [session, visible]);
  useEffect(() => () => session.setView({ lipPage: false }), [session]);

  /** Drag on the history sets the noise gate: sent while dragging (throttled), saved on release. */
  const dragGate = (event: TargetedPointerEvent<SVGSVGElement>) => {
    const view = event.currentTarget;
    const rect = view.getBoundingClientRect();
    const fraction = (110 - (event.clientY - rect.top) * view.viewBox.baseVal.height / rect.height) / 88;
    session.dragSetting('gate', Math.max(GATE_MIN, Math.min(GATE_MAX, Math.round(fraction * (dragScale.current ?? scale)))), 'lip-page');
  };
  const gateHandlers = {
    onPointerDown: (event: TargetedPointerEvent<SVGSVGElement>) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      dragScale.current = scale;
      dragGate(event);
    },
    onPointerMove: (event: TargetedPointerEvent<SVGSVGElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) dragGate(event);
    },
    onPointerUp: (event: TargetedPointerEvent<SVGSVGElement>) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      dragScale.current = null;
      session.commitSetting('gate', 'lip-page');
    },
    onPointerCancel: () => {
      if (dragScale.current === null) return;
      dragScale.current = null;
      session.commitSetting('gate', 'lip-page');
    },
  };

  return (
    <>
      <Card title="Status">
        <SettingSwitch id="lipEnabled" label="Lip sync" pressed={lip.lipEnabled} onToggle={() => session.setLipSync(!lip.lipEnabled, 'lip-page')} />
        <p role="status" hidden={!session.lipStatusText.value}>{session.lipStatusText.value}</p>
      </Card>

      <Card title="Microphone level" reset={['gate']} source="lip-page" off={off}>
        <p>{!connected ? 'Unavailable' : sample ? 'Sample readings · no microphone access' : session.demo ? 'Live readings from this device’s microphone' : 'Live readings from the suit’s microphone'}</p>
        <div class={s.micSample} hidden={!connected}>
          <div class={'flex items-center justify-between gap-3 ' + s.control}>
            <span>Level <SmoothReading value={level} decimals={session.demo ? 0 : 1} /></span>
            <button type="button" class={s.play} onClick={() => session.setMicPlaying(!playing)}>{sample ? (playing ? 'Pause sample' : 'Play sample') : (playing ? 'Pause readings' : 'Resume readings')}</button>
          </div>
          <div class={s.meter} role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={Math.max(gauge, level)} aria-valuenow={level}
            aria-valuetext={level + ', noise gate ' + lip.gate + (open ? ', gate open' : ', gate closed')} data-open={String(open)}
            style={{ '--gate': Math.min(100, lip.gate / gauge * 100) + '%' }}>
            <MeterFill level={level} scale={gauge} /><i class={s.marker} />
          </div>
          <MicHistory samples={samples} gate={lip.gate} scale={scale} interval={session.demo ? MIC_SAMPLE_MS : SUIT_SAMPLE_MS} handlers={gateHandlers} />
          <p>Drag the pink marker to set the noise gate. White dots show when the gate is open.</p>
          <Stats entries={[['Minimum', stats.min], ['Average', stats.avg], ['Maximum', stats.max]]} />
        </div>
        <SettingSlider id="gate" source="lip-page" />
      </Card>

      <Card title="Mouth shapes" reset={VISEMES} resetTitle="Mouth shape sensitivity" source="lip-page" off={off}
        actions={(
          <button type="button" class={s.editScales} aria-pressed={editing} aria-label="Edit mouth shape sensitivity" onClick={() => setEditing(on => !on)}>
            <DotIcon name={editing ? 'check' : 'edit'} />
          </button>
        )}>
        <p hidden={connected}>Unavailable</p>
        <div class={s.visemeSample} hidden={!connected}>
          {VISEMES.map((name, i) => {
            const rank = ranked.indexOf(name) + 1;
            const score = scores[i] ?? 0;
            const value = lip[name];
            return (
              <div key={name} class={[s.visemeScore, shape === name && s.active].filter(Boolean).join(' ')}>
                <span>{name}</span>
                <span class={s.track} data-rank={rank < 3 ? rank : 0} role="meter" aria-label={name + ' sound level'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={score}>
                  <ScoreFill score={score} />
                </span>
                <label class={s.scale} hidden={!editing}>
                  <RangeInput id={name} aria-label={RANGES[name].label} value={value} source="visemes" />
                  <output for={name}>{formatRange(name, value)}</output>
                </label>
              </div>
            );
          })}
          <ShapeHistory shape={shape} samples={samples} />
        </div>
        <p role="status" hidden={!(writeError && session.writeSource.value === 'visemes')}>Couldn't save the sensitivity. Try again.</p>
      </Card>

      <Card title="Tuning" reset={['size', 'response']} source="lip-page" off={off}>
        <SettingSlider id="size" source="lip-page" />
        <div class={s.choice}>
          <span id="response-label">Response</span>
          <SlideToggle variant="thirds" id="response" labelledBy="response-label" options={RESPONSES.map(value => ({ value, label: value, icon: OPTION_ICONS[value] }))}
            value={lip.response} onChange={value => session.changeSetting('response', value, 'lip-page')} />
        </div>
      </Card>
    </>
  );
}
