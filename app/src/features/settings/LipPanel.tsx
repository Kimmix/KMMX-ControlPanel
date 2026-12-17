import type { TargetedPointerEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { DotIcon } from '../../components/ui/DotIcon';
import { SlideToggle } from '../../components/ui/SlideToggle';
import { useSmoothed } from '../../hooks/useSmoothed';
import { useSession } from '../../state/context';
import { formatRange, OPTION_ICONS, RANGES, rangeFill, RESPONSES, VISEMES } from '../../state/defaults';
import { micScale, micStats } from '../../state/lipSync';
import { Card, SettingSlider, SettingSwitch, Stats } from './controls';
import s from './Settings.module.css';

// Lip sync (docs/REFERENCE.md › Lip sync): status, the microphone level with its noise gate, mouth-shape
// scores with their sensitivities, and tuning. Demo: the mockup's sample run. A real suit: the suit's own
// microphone, reported by the controller (viseme status and scores); the browser's microphone is never used.

const GATE_MIN = RANGES.gate.min;
const GATE_MAX = RANGES.gate.max;
/** History bars: x = 26 + 5i, y = 110 − 88·v/scale. */
const barY = (value: number, scale: number) => 110 - 88 * Math.min(value, scale) / scale;
const SHAPE_SLOTS = [[0, 38], [40, 24], [66, 34]] as const;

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
  const playing = session.micPlaying.value;
  const [editing, setEditing] = useState(false);
  const off = !lip.lipEnabled;
  const open = level >= lip.gate;
  const gateState = open ? 'Gate open' : 'Gate closed';
  const stats = micStats(samples);
  // The scale follows the readings and the gate, but holds still while a marker is dragged so it doesn't run away.
  const dragScale = useRef<number | null>(null);
  const scale = dragScale.current ?? micScale([...samples, level], lip.gate);
  const bars = samples.map((n, i) => `M${26 + i * 5} 110V${barY(n, scale)}`);

  // The sample run only plays while this page shows.
  useEffect(() => { session.setView({ lipPage: visible }); }, [session, visible]);
  useEffect(() => () => session.setView({ lipPage: false }), [session]);

  /** Drag on the gauge (x) or the history (y) sets the noise gate: sent while dragging (throttled), saved on release. */
  const dragGate = (event: TargetedPointerEvent<Element>, axis: 'x' | 'y') => {
    const view = event.currentTarget;
    const rect = view.getBoundingClientRect();
    const fraction = axis === 'x'
      ? (event.clientX - rect.left) / rect.width
      : (110 - (event.clientY - rect.top) * (view as SVGSVGElement).viewBox.baseVal.height / rect.height) / 88;
    session.dragSetting('gate', Math.max(GATE_MIN, Math.min(GATE_MAX, Math.round(fraction * (dragScale.current ?? scale)))), 'lip-page');
  };
  const gateHandlers = (axis: 'x' | 'y') => ({
    onPointerDown: (event: TargetedPointerEvent<Element>) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      dragScale.current = scale;
      dragGate(event, axis);
    },
    onPointerMove: (event: TargetedPointerEvent<Element>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) dragGate(event, axis);
    },
    onPointerUp: (event: TargetedPointerEvent<Element>) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      dragScale.current = null;
      session.commitSetting('gate', 'lip-page');
    },
    onPointerCancel: () => {
      if (dragScale.current === null) return;
      dragScale.current = null;
      session.commitSetting('gate', 'lip-page');
    },
  });

  return (
    <>
      <Card title="Status">
        <SettingSwitch id="lipEnabled" label="Lip sync" pressed={lip.lipEnabled} onToggle={() => session.setLipSync(!lip.lipEnabled, 'lip-page')} />
        <p role="status">{session.lipStatusText.value}</p>
      </Card>

      <Card title="Microphone level" reset={['gate']} source="lip-page" off={off}>
        <p>{!connected ? 'Unavailable' : session.demo ? 'Sample readings · no microphone access' : 'Live readings from the suit’s microphone'}</p>
        <div class={s.micSample} hidden={!connected}>
          <div class={'flex items-center justify-between gap-3 ' + s.control}>
            <span>Level <SmoothReading value={level} decimals={session.demo ? 0 : 1} /></span>
            <button type="button" class={s.play} onClick={() => session.setMicPlaying(!playing)}>{session.demo ? (playing ? 'Pause sample' : 'Play sample') : (playing ? 'Pause readings' : 'Resume readings')}</button>
          </div>
          <div class={s.gauge} role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={scale} aria-valuenow={Math.min(level, scale)}
            aria-valuetext={level + ' of ' + scale + ', noise gate ' + lip.gate + ', ' + gateState} data-open={String(open)}
            style={{ '--gate': Math.min(100, lip.gate / scale * 100) + '%' }} {...gateHandlers('x')}>
            <div class={s.meter}><MeterFill level={level} scale={scale} /><i class={s.marker} /></div>
          </div>
          <div class={s.gateState}><span>Noise gate · {lip.gate}</span><span>{gateState}</span></div>
          <svg class={s.history} viewBox="0 0 368 116" role="img" aria-label="Microphone history and noise gate activity" {...gateHandlers('y')}>
            <g style="mask-origin:view-box;mask-image:linear-gradient(to right, transparent 6%, black 18%, black 82%, transparent 94%)">
              <g stroke-linecap="round" stroke-width="3.3" stroke-dasharray=".01 5">
                <path d={bars.join('')} stroke="#56565e" />
                <path d={bars.filter((_, i) => (samples[i] ?? 0) >= lip.gate).join('')} stroke="white" />
              </g>
            </g>
            <path d={`M21 ${barY(lip.gate, scale)}H347`} stroke="var(--accent)" stroke-width="2" />
            <path transform={`translate(352 ${barY(lip.gate, scale)})`} d="M0 0L6 -3.5V3.5Z" fill="var(--accent)" />
            <text x="347" y="12" text-anchor="end" fill="#77777f" font-size="10" aria-hidden="true">{scale}</text>
          </svg>
          <p>Drag either pink marker to set the noise gate. White dots show when the gate is open.</p>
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
              <div key={name} class={[s.visemeScore, rank === 1 && s.active].filter(Boolean).join(' ')}>
                <span>{name}</span>
                <span class={s.track} data-rank={rank < 3 ? rank : 0} role="meter" aria-label={name + ' sound level'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={score}>
                  <ScoreFill score={score} />
                </span>
                <label class={s.scale} hidden={!editing}>
                  <input id={name} type="range" min={0} max={5} step={.01} aria-label={RANGES[name].label} value={value} style={{ '--lit': rangeFill(name, value) }}
                    onInput={event => session.dragSetting(name, +event.currentTarget.value, 'visemes')} onChange={() => session.commitSetting(name, 'visemes')} />
                  <output for={name}>{formatRange(name, value)}</output>
                </label>
              </div>
            );
          })}
          <div class={s.shapes} role="img" aria-label={ranked.slice(0, 3).join(', ') || 'No recent shapes'}>
            {ranked.slice(0, 3).map((name, i) => <span key={name} style={{ left: SHAPE_SLOTS[i]![0] + '%', width: SHAPE_SLOTS[i]![1] + '%' }}>{name}</span>)}
          </div>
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
