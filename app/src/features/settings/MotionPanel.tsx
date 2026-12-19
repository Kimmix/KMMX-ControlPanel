import { createBoopDemo } from './boopDemo';
import { BoopPanel } from './BoopPanel';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Option, optionGrid } from '../../components/ui/Option';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { useSession } from '../../state/context';
import { GESTURE_LABELS, GESTURES, OPTION_ICONS } from '../../state/defaults';
import { degrees } from '../dashboard/QuickSettings';
import { Card, SettingSlider, Stats } from './controls';
import s from './Settings.module.css';

// Motion & gestures (docs/REFERENCE.md › Motion & gestures): head orientation with the framed horizon,
// gesture detection and the glitch preview.

const GLITCH_MS = 950;
const SHAKE_MS = 260;

export function MotionPanel({ visible }: { visible: boolean }) {
  const session = useSession();
  const [boopDemo] = useState(() => session.demo ? createBoopDemo() : null);
  const motion = session.settings.value.motion;
  const { pitch, roll, ready } = session.orientation.value;
  const [glitch, setGlitch] = useState<number | null>(null);
  const demo = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const endGlitch = () => {
    clearTimeout(timer.current);
    demo.current?.getAnimations().forEach(animation => animation.cancel());
    setGlitch(null);
  };
  // Leaving the category or Settings, or hiding the tab, ends the preview.
  useEffect(() => { if (!visible) endGlitch(); }, [visible]);
  useEffect(() => {
    const onHide = () => { if (document.hidden) endGlitch(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { document.removeEventListener('visibilitychange', onHide); clearTimeout(timer.current); };
  }, []);

  const trigger = () => {
    endGlitch();
    session.previewGlitch();
    const strength = motion.glitchStrength;
    setGlitch(strength);
    if (!prefersReducedMotion() && strength) {
      const shift = strength * .1;
      demo.current?.animate([
        { transform: 'translateX(0)' }, { transform: 'translateX(' + shift + 'px)' }, { transform: 'translateX(' + -shift + 'px)' }, { transform: 'translateX(0)' },
      ], { duration: SHAKE_MS, iterations: 2 });
    }
    timer.current = setTimeout(endGlitch, GLITCH_MS);
  };

  return (
    <>
      <Card title="Head orientation">
        <p>{session.demo ? (session.localSensors.value.motion ? 'Live angles from this device’s motion sensor. Hold it upright, screen towards you.' : 'Sample angles from the motion sensor.') : ready ? 'Live angles from the motion sensor.' : 'Head movement readings are unavailable.'}</p>
        <Horizon pitch={pitch} roll={roll} />
        <Stats entries={[['Pitch', ready ? degrees(pitch) : '—', true], ['Roll', ready ? degrees(roll) : '—', true]]} />
        <Option class={s.option} onClick={session.recenter}>Recenter</Option>
      </Card>

      <Card title="Gesture detection" reset={[...GESTURES, 'tapSensitivity']}>
        <div class={optionGrid}>
          {GESTURES.map(key => (
            <Option key={key} id={key} class={s.option} icon={OPTION_ICONS[GESTURE_LABELS[key]]} aria-pressed={motion[key]}
              onClick={() => session.changeSetting(key, !motion[key])}>{GESTURE_LABELS[key]}</Option>
          ))}
        </div>
        <SettingSlider id="tapSensitivity" />
        <p>Lower values respond to lighter taps.</p>
      </Card>

      {visible && (boopDemo ? <BoopPanel {...boopDemo} /> : session.connection.value.connected && !session.connection.value.loading && session.boopCalibration
        ? <BoopPanel access={session.boopCalibration} subscribe={session.boopTelemetry} />
        : <Card title="Boop calibration"><p>Waiting for a connected suit…</p></Card>)}

      <Card title="Glitch" reset={['glitchIntensity', 'glitchStrength']}>
        <SettingSlider id="glitchIntensity" />
        <SettingSlider id="glitchStrength" />
        <div ref={demo} class={s.glitchDemo} role="status" data-active={String(glitch !== null && glitch > 0)} style={glitch === null ? undefined : { '--glow': glitch / 3 + 'px' }}>
          {glitch === null ? 'Ready' : 'Glitch preview · ' + glitch + '%'}
        </div>
        <Option class={s.option} icon="bolt" onClick={trigger}>Trigger glitch</Option>
      </Card>
    </>
  );
}

/** Framed horizon (the mockup's framedHorizon()): the scene rolls and pitches behind a fixed reticle. */
function Horizon({ pitch, roll }: { pitch: number; roll: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(360);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.height) setWidth(Math.max(360, 180 * rect.width / rect.height));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const frameWidth = width - 94;
  const frameLeft = -frameWidth / 2;
  const center = 64 + frameWidth / 2;
  const sceneRadius = Math.max(200, width / 2);
  const rail = (angle: number, length: number, transform: string) => {
    const steps = 2 * Math.round(length / 12);
    const offset = angle * length / 90;
    return (
      <g transform={transform}>
        {Array.from({ length: steps + 1 }, (_, i) => <circle key={i} cx={length * (i / steps - .5)} r="2" fill="#55555e" />)}
        <path d={`M0 0H${offset}`} stroke="white" stroke-width="4" />
        <path d="M0 -7v14" stroke="white" stroke-width="1.5" />
      </g>
    );
  };
  return (
    <svg ref={svg} class={s.orientation} viewBox={`0 0 ${width} 180`} aria-hidden="true">
      <defs>
        <pattern id="motion-dots" width="5" height="5" patternUnits="userSpaceOnUse">
          <circle cx="2.5" cy="2.5" r="1.45" fill="#97979e" />
        </pattern>
        <linearGradient id="motion-fade">
          <stop stop-color="white" stop-opacity="0" />
          <stop offset="14%" stop-color="white" />
          <stop offset="86%" stop-color="white" />
          <stop offset="100%" stop-color="white" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="motion-fade-y" href="#motion-fade" x2="0%" y2="100%" />
        <mask id="motion-vertical" maskUnits="userSpaceOnUse" x={frameLeft} y="-62" width={frameWidth} height="124">
          <rect x={frameLeft} y="-62" width={frameWidth} height="124" fill="url(#motion-fade-y)" />
        </mask>
        <mask id="motion-frame" maskUnits="userSpaceOnUse" x={frameLeft} y="-62" width={frameWidth} height="124">
          <rect x={frameLeft} y="-62" width={frameWidth} height="124" rx="12" fill="url(#motion-fade)" mask="url(#motion-vertical)" />
        </mask>
      </defs>
      <g transform={`translate(${center} 76)`}>
        <g mask="url(#motion-frame)">
          <g transform={`rotate(${-roll}) translate(0 ${pitch * .85})`}>
            <rect x={-sceneRadius} y={-sceneRadius} width={2 * sceneRadius} height={sceneRadius} fill="url(#motion-dots)" />
            <path d={`M${-sceneRadius} 0H${sceneRadius}`} stroke="white" stroke-width="2" />
            {Array.from({ length: 13 }, (_, i) => <path key={i} d={`M-13 ${(i - 6) * 15}h26`} stroke="#ffffffad" />)}
          </g>
        </g>
        <path d="M-35 0h21l5 5M35 0H14l-5 5" stroke="var(--accent)" stroke-width="3" fill="none" />
        <circle r="3" fill="var(--accent)" />
      </g>
      {rail(pitch, 116, 'translate(40 76) rotate(-90)')}
      {rail(roll, frameWidth - 12, `translate(${center} 159)`)}
      <text transform="translate(19 76) rotate(-90)">Pitch</text>
      <text x="39" y="163">Roll</text>
    </svg>
  );
}
