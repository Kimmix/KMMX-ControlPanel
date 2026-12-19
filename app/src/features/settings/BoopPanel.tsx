import { useEffect, useRef, useState } from 'preact/hooks';
import { BoopGraph, HISTORY_SECONDS, type Reading } from './BoopGraph';
import { BoopLearner, previewReadings, TARGET } from './boopLearning';
import { validBoop, type BoopAccess, type BoopCommand, type BoopSettings, type SubscribeBoop } from '../../device/boop';
import { Card } from './controls';
import s from './Boop.module.css';

const labels = {
  empty: 'Empty visor (mm)', touch: 'Nose touch (mm)', release: 'Release', activation: 'Activation', full: 'Full boop',
};
const fields = Object.keys(labels) as (keyof BoopSettings)[];
const messages = ['', 'Keep the visor clear…', 'Hold your finger on the nose…', 'Invalid calibration.', 'Too few readings. Try again.', 'Save failed.'];

interface Props {
  access: BoopAccess;
  subscribe?: SubscribeBoop;
  simulation?: { playing: boolean; mm: number; training: boolean };
}

export function BoopPanel({ access, subscribe, simulation }: Props) {
  const [readings, setReadings] = useState<Reading[]>([]);
  const [active, setActive] = useState(false);
  const [live, setLive] = useState<Awaited<ReturnType<BoopAccess>>>();
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState<BoopSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [streamError, setStreamError] = useState('');
  const [commandError, setCommandError] = useState('');
  const capture = useRef<'empty' | 'touch' | null>(null);
  const writing = useRef(false);
  const calibration = useRef<Awaited<ReturnType<BoopAccess>>>(undefined);
  const learner = useRef<BoopLearner | null>(null);
  const [auto, setAuto] = useState<{ before: BoopSettings; session: BoopLearner; review: boolean }>();

  function startLearning() {
    if (!draft) return;
    const session = new BoopLearner();
    learner.current = session;
    setAuto({ before: auto?.before ?? draft, session, review: false });
    setCommandError('');
    if (simulation) simulation.training = true;
  }

  function finishLearning() {
    const result = learner.current?.result;
    if (!result?.stable || !result.settings) return;
    learner.current = null;
    setDraft(result.settings);
    setAuto(current => current && { ...current, review: true });
  }

  function closeLearning() {
    learner.current = null;
    setAuto(undefined);
    if (simulation) simulation.training = false;
  }

  function display(data: NonNullable<Awaited<ReturnType<BoopAccess>>>) {
    setLive(data);
    if (data.status !== 1) learner.current?.interrupt();
    if (data.status === 1) {
      const time = performance.now();
      learner.current?.add(data.mm, time);
      if (learner.current?.ready) finishLearning();
      setActive(old => data.proximity >= data.settings.activation || (old && data.proximity > data.settings.release));
      setReadings(old => {
        const last = old.at(-1);
        if (simulation && !simulation.playing && last?.value === data.proximity && last.mm === data.mm) return old;
        return [...old.filter(point => time - point.time <= HISTORY_SECONDS * 1000), { time, value: data.proximity, mm: data.mm }];
      });
    }
  }

  function receive(data: Awaited<ReturnType<BoopAccess>>, command?: BoopCommand) {
    calibration.current = data;
    setMissing(!data);
    setError('');
    if (!data) return setLive(undefined);
    display(data);
    const field = capture.current;
    if (data.result !== 1 && data.result !== 2) {
      capture.current = null;
      setDraft(old => {
        if (!old || (command === 'reset' && !data.result)) return data.settings;
        return field && !data.result ? { ...old, [field]: data.median } : old;
      });
    }
  }

  useEffect(() => {
    let stopped = false;
    let unsubscribe: (() => void) | undefined;
    let watchdog: ReturnType<typeof setTimeout>;
    function watchStream() {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => setStreamError('Live telemetry interrupted. Waiting for sensor data…'), 600);
    }
    let timer: ReturnType<typeof setTimeout>;
    function visibility() {
      if (document.hidden) {
        learner.current?.interrupt();
        unsubscribe?.();
        unsubscribe = undefined;
        clearTimeout(watchdog);
      } else if (!simulation && !unsubscribe && calibration.current) {
        const unavailable = 'Live telemetry unavailable. Check the connection and update the suit firmware.';
        if (!subscribe) return setStreamError(unavailable);
        watchStream();
        unsubscribe = subscribe(packet => {
          if (stopped || document.hidden) return;
          if (!packet) {
            clearTimeout(watchdog);
            return setStreamError(unavailable);
          }
          watchStream();
          setStreamError('');
          const record = calibration.current;
          if (record) {
            if (record.result !== 1 && record.result !== 2) setError('');
            display({ ...record, ...packet });
          }
        });
      }
    }
    async function poll() {
      // Capture results and medians exist only in the calibration record.
      const result = calibration.current?.result;
      if (!writing.current && !document.hidden && (simulation || !calibration.current || result === 1 || result === 2)) {
        try {
          const data = await access();
          if (stopped) return;
          if (!writing.current) {
            receive(data);
            if (data && !unsubscribe) visibility();
          }
          if (!data) return;
        } catch {
          if (!stopped && !writing.current) setError('Unable to read the sensor. Retrying…');
        }
      }
      if (!stopped) timer = setTimeout(poll, simulation ? 100 : 200);
    }
    document.addEventListener('visibilitychange', visibility);
    void poll();
    return () => {
      stopped = true;
      if (simulation) simulation.training = false;
      clearTimeout(timer);
      clearTimeout(watchdog);
      document.removeEventListener('visibilitychange', visibility);
      unsubscribe?.();
    };
  }, [access, subscribe, simulation]);

  async function send(command: BoopCommand) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setCommandError('');
    if (command === 'empty' || command === 'touch') capture.current = command;
    try {
      const response = await access(command);
      receive(response, command);
      if (typeof command !== 'string' && response?.result === 0) closeLearning();
    } catch {
      capture.current = null;
      setCommandError('Command failed. Check the connection and retry.');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  if (!live) return (
    <Card title="Boop calibration">
      <p role="status">{error || (missing
        ? 'The suit did not expose the calibration service. Install firmware with VL6180X calibration support, then disconnect and reconnect the suit.'
        : 'Checking for the VL6180X sensor…')}</p>
    </Card>
  );
  if (!live.status) return <Card title="Boop calibration"><p>No VL6180X detected.</p></Card>;
  const locked = busy || live.result === 1 || live.result === 2;
  const changed = draft && fields.some(key => draft[key] !== live.settings[key]);
  const valid = live.status === 1 && !error && !streamError;
  const learning = auto && !auto.review;
  const estimate = auto?.session.result;
  const settings = learning ? estimate?.settings ?? live.settings : draft ?? live.settings;
  const preview = auto?.review && validBoop(settings);
  const test = preview ? previewReadings(readings, settings) : undefined;
  const points = test?.points ?? readings;
  const value = preview ? points.at(-1)?.value ?? 0 : live.proximity;
  const engaged = test?.active ?? active;
  const state = !valid ? 'Unavailable' : value >= (preview ? settings : live.settings).full ? 'Full boop' : engaged ? 'Active' : 'Released';
  const capturing = busy && capture.current;
  return (
    <Card title="Boop calibration" class={s.panel}>
      {simulation && <p>Demo · Simulated sensor</p>}
      <div class={s.display}>
        {!simulation && <p class="mb-2">VL6180X{live.status === 1 ? '' : live.status === 2 ? ' · Range error ' + live.error : ' · Stale'}</p>}
        <BoopGraph settings={validBoop(settings) ? settings : live.settings} change={setDraft} state={state} active={engaged}
          readings={points} locked={locked || !draft} mm={live.mm} value={value} valid={valid} simulation={simulation}
          learning={!!learning} guides={!!estimate?.settings} preview={!!preview} />
      </div>
      {auto ? <div class={s.learning}>
        <div class={s.summary}>
          <h3>{learning ? 'Learning boops' : 'Test calibration'}</h3>
          <span>{auto.session.accepted} accepted · {auto.session.ignored} ignored</span>
        </div>
        {learning && <progress aria-label="Accepted boops" max={TARGET} value={auto.session.accepted} />}
        <p role="status">{learning ? auto.session.hint : 'Try a few boops. This preview stays in the app until you select Apply.'}</p>
        {estimate?.settings && <p>Empty visor {settings.empty} mm · Nose touch {settings.touch} mm</p>}
        <div class={s.summary}>
          <button disabled={locked} onClick={() => { setDraft(auto.before); closeLearning(); }}>Cancel</button>
          {learning ? <button disabled={!estimate?.stable || !valid} onClick={finishLearning}>Finish early</button>
            : <button disabled={locked} onClick={startLearning}>Try again</button>}
        </div>
      </div> : <>
      <button class={s.auto} disabled={locked || !valid || !draft} onClick={startLearning}>Auto calibrate</button>
      <h3>Capture distances</h3>
      <p>Hold each position for two seconds or enter the distances manually.</p>
      <div class={s.capture}>
        {draft && (['empty','touch'] as const).map(key => (
          <div key={key}>
            <label>{labels[key]}
              <input type="number" inputMode="numeric" min={0} max={249} disabled={locked}
                value={Number.isNaN(draft[key]) ? '' : draft[key]}
                onInput={e => setDraft({ ...draft, [key]: e.currentTarget.valueAsNumber })} />
            </label>
            <button disabled={locked || !valid} onClick={() => send(key)}>Capture {key}</button>
          </div>
        ))}
      </div>
      {draft && !validBoop(draft) && <p>Use whole numbers from 0 to 249 mm. Empty must be at least 5 mm above touch.</p>}
      </>}
      {!learning && <div class={s.actions}>
        <div>
          <div role="status">{error || commandError || (capturing ? messages[capturing === 'empty' ? 1 : 2] : messages[live.result]) || streamError ||
            (changed ? 'Apply changes before saving.' : live.dirty ? 'Applied · Unsaved' :
              live.calibrated ? 'Calibrated · Saved' : 'Factory mapping')}</div>
          <p>{simulation ? 'Demo saves last for this session.' : 'Apply until restart. Save to keep changes.'}</p>
        </div>
        {!auto && <button disabled={locked} onClick={() => send('reset')}>Reset</button>}
        <button disabled={locked || !draft || !validBoop(draft)} onClick={() => draft && send(draft)}>Apply</button>
        <button disabled={locked || !!auto || changed || !live.dirty} onClick={() => send('save')}>Save</button>
      </div>}
      {learning && (streamError || error) && <p role="alert">{streamError || error}</p>}
    </Card>
  );
}
