import { useEffect, useRef, useState } from 'preact/hooks';
import { browserHasBluetooth } from '../../device/support';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { useSession } from '../../state/context';
import { PAIRING_STEPS, STEP_LABELS, type PairingStage } from '../../state/pairing';
import { dissolve } from '../../utils/dissolve';
import { createLedField, FLY_DELAY, FLY_MS, type LedField } from './ledField';
import styles from './Splash.module.css';

// Pairing splash (03 Console in splash-ideas.html): the LED field with readable status, six steps and the
// boot log. Connect pairs (the browser's device chooser for a real suit, the simulated run in demo mode);
// Continue offline goes straight to the panel. With a real suit a link opens the demo (?demo).

const SPLASH_EXIT_MS = 300;
const REDUCED_LEAVE_MS = 600;
const FADE_MS = 400;

interface SplashProps {
  deviceName: string;
  /** Where the logo's dots land: the header mark. */
  markBox: () => DOMRect | null;
  /** The panel underneath becomes interactive. */
  onRelease: () => void;
  /** Start the panel boot animation. */
  onBoot: () => void;
  /** The splash has gone; unmount it and focus the panel. */
  onClosed: () => void;
}

export function Splash({ deviceName, markBox, onRelease, onBoot, onClosed }: SplashProps) {
  const session = useSession();
  const { percent, lines, error } = session.pairing.value;
  const stage = session.pairingStage.value;
  const busy = stage !== 'idle';
  const [phase, setPhase] = useState<'shown' | 'flying' | 'fading'>('shown');
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const connect = useRef<HTMLButtonElement>(null);
  const field = useRef<LedField | null>(null);

  useEffect(() => {
    if (canvas.current) field.current = createLedField(canvas.current, markBox);
    connect.current?.focus();
    return () => { field.current?.dispose(); field.current = null; };
  }, [markBox]);

  useEffect(() => { field.current?.setProgress(stage, percent); }, [stage, percent]);

  const leave = () => {
    onRelease();
    onBoot();
    const el = section.current;
    if (!el) return onClosed();
    void dissolve(el, true, SPLASH_EXIT_MS).then(() => { el.hidden = true; onClosed(); });
  };

  // Connected: the panel unlocks underneath, the logo pulses, then its dots fly into the header mark.
  useEffect(() => {
    if (stage !== 'done') return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (prefersReducedMotion()) {
      timers.push(setTimeout(leave, REDUCED_LEAVE_MS));
    } else {
      field.current?.fly(FLY_DELAY);
      timers.push(
        setTimeout(() => setPhase('flying'), FLY_DELAY),
        setTimeout(() => { setPhase('fading'); onBoot(); }, FLY_DELAY + FLY_MS),
        setTimeout(() => { onRelease(); onClosed(); }, FLY_DELAY + FLY_MS + FADE_MS),
      );
    }
    return () => timers.forEach(clearTimeout);
    // Runs once, when pairing completes; the callbacks are stable.
  }, [stage]);

  const pair = () => { if (!session.pair()) field.current?.nudge(); };
  const step = PAIRING_STEPS.indexOf(percent as (typeof PAIRING_STEPS)[number]);
  const [title, body] = copy(stage, percent, deviceName, error);

  return (
    <section ref={section} class={[styles.splash, phase !== 'shown' && styles.flying, phase === 'fading' && styles.fading].filter(Boolean).join(' ')}
      aria-label="Pair with your suit" data-splash>
      <canvas ref={canvas} class={styles.matrix} aria-hidden="true" onClick={pair} />
      <div class={styles.info}>
        <div class={styles.status} role="status">
          <h2 class={styles.state}>{title}</h2>
          <p class={styles.body}>{body}</p>
        </div>
        <p class={styles.unsupported} role="alert" hidden={browserHasBluetooth()}>
          {/* Chrome hides navigator.bluetooth on plain-http LAN addresses, which looks like an unsupported browser. */}
          {isSecureContext
            ? "This browser can't use Bluetooth. Open the panel in Chrome or Edge on Android, Windows, macOS or ChromeOS. The simulated controller still works here."
            : `Bluetooth needs a secure address. Open the panel at localhost or over HTTPS instead of ${location.host}. The simulated controller still works here.`}
        </p>
        <div class={styles.track}>
          <div class={styles.readout}>
            <span>{busy ? 'Step ' + (step + 1) + ' of 6 · ' + STEP_LABELS[step] : 'Not connected'}</span>
            <span class={styles.percent}>{busy ? percent + '%' : '—'}</span>
          </div>
          <ol class={styles.steps} aria-hidden="true">
            {STEP_LABELS.map((label, i) => {
              const at = PAIRING_STEPS[i] ?? 0;
              const state = at < percent || (at === percent && stage === 'done') ? styles.done : at === percent ? styles.now : undefined;
              return <li key={label} class={state}>{label}</li>;
            })}
          </ol>
        </div>
        <div class={styles.actions}>
          <button ref={connect} type="button" class={styles.action} disabled={busy} onClick={pair}>
            <svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="m7 7 10 10-5 5V2l5 5L7 17" /></svg>
            <span>{!busy ? 'Connect' : stage === 'done' ? 'Connected' : 'Pairing…'}</span>
          </button>
          <button type="button" class={styles.action + ' ' + styles.offline} disabled={busy} onClick={leave}>
            Continue offline
            <svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14M12 5l7 7-7 7" /></svg>
          </button>
        </div>
        {!session.demo && <a class={styles.demo} href="?demo">No suit nearby? Try the demo</a>}
        <div class={styles.logBox} aria-hidden="true">
          <p class={styles.logTitle}>Boot log</p>
          <ol class={styles.log}>
            {lines.slice(-10).map((line, i) => (
              <li key={i} class={line.final ? styles.fin : undefined}>{line.text}{line.status && <>{'  '}<em>{line.status}</em></>}</li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

const LOADING: Record<number, string> = { 65: 'Reading the suit’s services.', 75: 'Syncing your settings.', 90: 'Reading face and fan state.' };

function copy(stage: PairingStage, percent: number, deviceName: string, error?: string): [string, string] {
  switch (stage) {
    case 'idle': return ['Tap to pair', error ?? "Turn on the suit, then choose it from your browser's device list."];
    case 'search': return ['Searching', "Choose your suit in the browser's device list."];
    case 'connect': return ['Connecting', 'Opening a link to ' + deviceName + '.'];
    case 'load': return ['Loading', LOADING[percent] ?? ''];
    case 'done': return ['Connected', 'Opening the panel.'];
  }
}
