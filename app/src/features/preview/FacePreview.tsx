import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { DotIcon } from '../../components/ui/DotIcon';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useNavigation, useSession } from '../../state/context';
import { drawFace, isAnimated } from './drawFace';
import styles from './FacePreview.module.css';

const SPIN_ROLLS = 10;
const SPIN_MS = 65;
const SELECT_FADE_MS = 160;
const SHAKE_MS = 260;

/**
 * Draw the current face into a canvas on every change and resize; run a frame loop only for animated
 * effects while the canvas is visible. Frames stay local to the canvas.
 */
function useFaceCanvas(canvas: RefObject<HTMLCanvasElement | null>, showReels: boolean) {
  const session = useSession();
  const reduced = useReducedMotion();
  const expression = session.expression.value;
  const display = session.settings.value.display;
  const faceSize = session.capabilities.value.faceSize;
  const slots = showReels && session.slots.value;
  const reels = session.reels.value;
  const reaction = session.reaction.value?.face ?? null;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let frame = 0;
    const draw = () => {
      cancelAnimationFrame(frame);
      if (document.hidden || !el.offsetWidth) return;
      drawFace(el, { expression, display, faceSize, reels: slots ? reels : null, time: reduced ? 0 : performance.now(), reaction });
      if (!reduced && isAnimated(display)) frame = requestAnimationFrame(draw);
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
  }, [canvas, expression, display, faceSize, slots, reels, reduced, reaction]);
  return { reduced };
}

/** The face preview: LED dot render of the current expression, caption, Slots and the name readout. */
export function FacePreview() {
  const session = useSession();
  const nav = useNavigation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const spinButton = useRef<HTMLButtonElement>(null);
  const spinTimer = useRef<ReturnType<typeof setInterval>>(undefined);
  const { reduced } = useFaceCanvas(canvas, true);

  const expression = session.expression.value;
  const slots = session.slots.value;
  const lipEnabled = session.settings.value.lip.lipEnabled;
  const reaction = session.reaction.value;
  const settingsOpen = nav.open.value;

  // Choosing a tile fades the face in from .48 (not on first render).
  const shown = useRef(expression);
  useEffect(() => {
    if (shown.current === expression) return;
    shown.current = expression;
    if (!reduced) canvas.current?.animate([{ opacity: .48 }, { opacity: 1 }], { duration: SELECT_FADE_MS });
  }, [expression, reduced]);

  // Glitch shakes the face ±strength × .1 px, three times.
  useEffect(() => {
    if (!reaction || reaction.name !== 'glitch' || !reaction.firing || reduced) return;
    const shift = session.settings.peek().motion.glitchStrength * .1;
    if (!shift || reaction.face !== 'glitch') return;
    canvas.current?.animate([
      { transform: 'translateX(0)' }, { transform: 'translateX(' + shift + 'px)', opacity: .6 }, { transform: 'translateX(' + -shift + 'px)' }, { transform: 'translateX(0)' },
    ], { duration: SHAKE_MS, iterations: 3 });
  }, [reaction?.shot]);

  // Settings opening or the tab hiding stops a spin and the face's animations.
  useEffect(() => {
    if (!settingsOpen) return;
    clearInterval(spinTimer.current);
    canvas.current?.getAnimations().forEach(animation => animation.cancel());
  }, [settingsOpen]);
  useEffect(() => {
    const onHide = () => { if (document.hidden) clearInterval(spinTimer.current); };
    document.addEventListener('visibilitychange', onHide);
    return () => { document.removeEventListener('visibilitychange', onHide); clearInterval(spinTimer.current); };
  }, []);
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

/** Display & colors' preview: the same face (never the slot machine) with a plain name readout. */
export function SettingsFacePreview({ class: className, noteClass }: { class?: string; noteClass?: string }) {
  const session = useSession();
  const canvas = useRef<HTMLCanvasElement>(null);
  useFaceCanvas(canvas, false);
  const { eyes, mouth } = session.expression.value;
  return (
    <div class={[styles.preview, styles.inSettings, className].filter(Boolean).join(' ')}>
      <canvas ref={canvas} class={styles.face} aria-hidden="true" />
      <div class={styles.settingsCaption}><span class={styles.label}>Face preview</span></div>
      <div />
      <div class={noteClass}>{eyes + ' · ' + mouth}</div>
    </div>
  );
}
