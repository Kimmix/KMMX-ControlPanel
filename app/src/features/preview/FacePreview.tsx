import { useEffect, useRef } from 'preact/hooks';
import { DotIcon } from '../../components/ui/DotIcon';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useSession } from '../../state/context';
import { drawFace, isAnimated } from './drawFace';
import styles from './FacePreview.module.css';

const SPIN_ROLLS = 10;
const SPIN_MS = 65;
const SELECT_FADE_MS = 160;

/** The face preview: LED dot render of the current expression, caption, Slots and the name readout. */
export function FacePreview() {
  const session = useSession();
  const reduced = useReducedMotion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const spinButton = useRef<HTMLButtonElement>(null);
  const spinTimer = useRef<ReturnType<typeof setInterval>>(undefined);

  const expression = session.expression.value;
  const display = session.display.value;
  const slots = session.slots.value;
  const reels = session.reels.value;
  const lipEnabled = session.lipEnabled.value;
  const faceSize = session.capabilities.faceSize;

  // Redraw on every change and resize; run a frame loop only for animated effects. Frames stay local.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let frame = 0;
    const animate = !reduced && isAnimated(display);
    const draw = () => {
      cancelAnimationFrame(frame);
      if (document.hidden) return;
      drawFace(el, { expression, display, faceSize, reels: slots ? reels : null, time: reduced ? 0 : performance.now() });
      if (animate) frame = requestAnimationFrame(draw);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    document.addEventListener('visibilitychange', draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', draw);
    };
  }, [expression, display, faceSize, slots, reels, reduced]);

  // Choosing a tile fades the face in from .48 (not on first render).
  const shown = useRef(expression);
  useEffect(() => {
    if (shown.current === expression) return;
    shown.current = expression;
    if (!reduced) canvas.current?.animate([{ opacity: .48 }, { opacity: 1 }], { duration: SELECT_FADE_MS });
  }, [expression, reduced]);

  useEffect(() => () => clearInterval(spinTimer.current), []);
  useEffect(() => { if (!slots) clearInterval(spinTimer.current); }, [slots]);

  const spin = () => {
    session.spin();
    clearInterval(spinTimer.current);
    let turns = reduced ? 1 : SPIN_ROLLS;
    const roll = () => {
      const value = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
      session.setReels(value);
      if (--turns === 0) {
        clearInterval(spinTimer.current);
        spinButton.current?.setAttribute('aria-label', 'Spin again. Result ' + value);
      }
    };
    if (turns > 1) spinTimer.current = setInterval(roll, SPIN_MS);
    roll();
  };

  return (
    <div class={styles.preview} data-boot>
      <canvas ref={canvas} class={styles.face} aria-hidden="true" />
      <div class={styles.caption}>
        <span class={styles.label}>{slots ? 'Slot machine' : 'Face preview'}</span>
        <button type="button" class={styles.slots} aria-pressed={slots} onClick={session.toggleSlots}>
          <DotIcon name="slots" />Slots
        </button>
      </div>
      <div />
      <div class={styles.readout} aria-live="polite" hidden={slots}>
        <span class={'flex items-center gap-2 ' + styles.part}><DotIcon name="eye" /><span>{expression.eyes}</span></span>
        <span class={'flex items-center gap-2 ' + styles.part}><DotIcon name="mouth" /><span>{lipEnabled ? 'Lip sync' : expression.mouth}</span></span>
      </div>
      <button type="button" ref={spinButton} class={styles.spin} hidden={!slots} onClick={spin}>Spin</button>
    </div>
  );
}
