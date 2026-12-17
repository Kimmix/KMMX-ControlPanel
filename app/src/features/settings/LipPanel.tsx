import type { TargetedPointerEvent } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { DotIcon } from '../../components/ui/DotIcon';
import { SlideToggle } from '../../components/ui/SlideToggle';
import { useSession } from '../../state/context';
import { formatRange, OPTION_ICONS, RANGES, rangeFill, RESPONSES, VISEMES } from '../../state/defaults';
import { micStats } from '../../state/lipSync';
import { Card, SettingSlider, SettingSwitch, Stats } from './controls';
import s from './Settings.module.css';

// Lip sync (docs/REFERENCE.md › Lip sync): status, the microphone level with its noise gate, mouth-shape
// scores with their sensitivities, and tuning. Demo: the mockup's sample run. A real suit: the suit's own
// microphone, reported by the controller (viseme status and scores); the browser's microphone is never used.

const GATE_MIN = RANGES.gate.min;
const GATE_MAX = RANGES.gate.max;
/** History bars: x = 26 + 5i, y = 110 − 88·v/10000. */
const barY = (value: number) => 110 - 88 * value / 10000;
const SHAPE_SLOTS = [[0, 38], [40, 24], [66, 34]] as const;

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
  const bars = samples.map((n, i) => `M${26 + i * 5} 110V${barY(n)}`);

  // The sample run only plays while this page shows.
  useEffect(() => { session.setView({ lipPage: visible }); }, [session, visible]);
  useEffect(() => () => session.setView({ lipPage: false }), [session]);

  /** Drag on the gauge (x) or the history (y) sets the noise gate; it is written on release. */
  const dragGate = (event: TargetedPointerEvent<Element>, axis: 'x' | 'y') => {
    const view = event.currentTarget;
    const rect = view.getBoundingClientRect();
    const fraction = axis === 'x'
      ? (event.clientX - rect.left) / rect.width
      : (110 - (event.clientY - rect.top) * (view as SVGSVGElement).viewBox.baseVal.height / rect.height) / 88;
    session.setSetting('gate', Math.max(GATE_MIN, Math.min(GATE_MAX, Math.round(fraction * 10000))));
  };
  const gateHandlers = (axis: 'x' | 'y') => ({
    onPointerDown: (event: TargetedPointerEvent<Element>) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      dragGate(event, axis);
    },
    onPointerMove: (event: TargetedPointerEvent<Element>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) dragGate(event, axis);
    },
    onPointerUp: (event: TargetedPointerEvent<Element>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) session.commitSetting('gate', 'lip-page');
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
            <span>Level <output aria-live="off">{level}</output></span>
            <button type="button" class={s.play} onClick={() => session.setMicPlaying(!playing)}>{session.demo ? (playing ? 'Pause sample' : 'Play sample') : (playing ? 'Pause readings' : 'Resume readings')}</button>
          </div>
          <div class={s.gauge} role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={10000} aria-valuenow={level}
            aria-valuetext={level + ' of 10000, noise gate ' + lip.gate + ', ' + gateState} data-open={String(open)}
            style={{ '--level': level / 100 + '%', '--gate': lip.gate / 100 + '%' }} {...gateHandlers('x')}>
            <div class={s.meter}><span class={s.fill} /><i class={s.marker} /></div>
          </div>
          <div class={s.gateState}><span>Noise gate · {lip.gate}</span><span>{gateState}</span></div>
          <svg class={s.history} viewBox="0 0 368 116" role="img" aria-label="Microphone history and noise gate activity" {...gateHandlers('y')}>
            <g style="mask-origin:view-box;mask-image:linear-gradient(to right, transparent 6%, black 18%, black 82%, transparent 94%)">
              <g stroke-linecap="round" stroke-width="3.3" stroke-dasharray=".01 5">
                <path d={bars.join('')} stroke="#56565e" />
                <path d={bars.filter((_, i) => (samples[i] ?? 0) >= lip.gate).join('')} stroke="white" />
              </g>
            </g>
            <path d={`M21 ${barY(lip.gate)}H347`} stroke="var(--accent)" stroke-width="2" />
            <path transform={`translate(352 ${barY(lip.gate)})`} d="M0 0L6 -3.5V3.5Z" fill="var(--accent)" />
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
                  <i style={{ width: Math.min(100, score * 2) + '%' }} />
                </span>
                <label class={s.scale} hidden={!editing}>
                  <input id={name} type="range" min={0} max={5} step={.01} aria-label={RANGES[name].label} value={value} style={{ '--lit': rangeFill(name, value) }}
                    onInput={event => session.setSetting(name, +event.currentTarget.value)} onChange={() => session.commitSetting(name, 'visemes')} />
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
