import type { Ref } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { DotIcon } from '../ui/DotIcon';
import { Logo, Mark } from '../ui/Wordmark';
import styles from './Header.module.css';

/** Every header status shares one cell, sized by the longest, so the button keeps its width. */
const STATUS_SPACERS = ['Disconnected', 'Update failed', 'Connecting…', 'Restarting…'];

interface HeaderProps {
  deviceName: string;
  status: { long: string; short: string };
  fps: readonly number[];
  markRef?: Ref<SVGSVGElement>;
  onHome?: () => void;
}

export function Header({ deviceName, status, fps, markRef, onHome }: HeaderProps) {
  return (
    <header class={styles.header}>
      <h1 class={styles.title}>
        <button type="button" class={styles.home} aria-label="KMMX Control Panel, go to Face" onClick={onHome}>
          <Mark class={styles.mark} svgRef={markRef} />
          <span data-boot><Logo class={styles.logo} /></span>
        </button>
        <span class={styles.tagline} aria-hidden="true" data-boot>Control Panel</span>
      </h1>
      <div class="flex items-center gap-2.5">
        {/* The device dialog and Settings arrive with milestone 3. */}
        <button type="button" class={styles.device} aria-haspopup="dialog" aria-label={deviceName + ' · ' + status.long} data-boot>
          <SignalBars />
          <span class={styles.name}>
            <b>{deviceName}</b>
            <span class={styles.statusSlot}>
              <small>{status.short}</small>
              {STATUS_SPACERS.map(text => <small key={text} aria-hidden="true">{text}</small>)}
            </span>
          </span>
          <FpsGauge history={fps} />
        </button>
        <button type="button" class={styles.settings} aria-label="Settings" aria-expanded="false" data-boot>
          <DotIcon name="gear" />
        </button>
      </div>
    </header>
  );
}

/** Four dot columns, bottom aligned; the first stays lit while offline. */
function SignalBars() {
  return (
    <svg class={styles.bars} viewBox="0 0 7 9" aria-hidden="true">
      {[3, 5, 7, 9].flatMap((height, bar) => Array.from({ length: height }, (_, i) => (
        <circle key={bar + ',' + i} class={bar === 0 ? styles.b1 : undefined} cx={bar * 2 + .5} cy={9 - height + i + .5} r={.42} />
      )))}
    </svg>
  );
}

/** FPS line over 30–66 fps for the last 40 samples, and the latest reading ("—" with no data). */
function FpsGauge({ history }: { history: readonly number[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = history.at(-1);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => {
      const ratio = window.devicePixelRatio || 1, w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) {
        el.width = Math.round(w * ratio);
        el.height = Math.round(h * ratio);
      }
      const ctx = el.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!history.length) return;
      const lo = 30, hi = 66, level = (fps: number) => Math.max(0, Math.min(1, (fps - lo) / (hi - lo)));
      const step = w / 39, recent = history.slice(-40), offset = w - (recent.length - 1) * step;
      ctx.beginPath();
      recent.forEach((fps, i) => ctx.lineTo(offset + i * step, h - 2 - level(fps) * (h - 4)));
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.stroke();
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [history]);

  return (
    <span class={styles.gauge} aria-hidden="true">
      <canvas ref={canvas} />
      <b>{now ?? '—'}</b>
      <i>fps</i>
    </span>
  );
}
