import type { ReadonlySignal } from '@preact/signals';
import type { Ref } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { DotIcon } from '../ui/DotIcon';
import { Logo, Mark } from '../ui/Wordmark';
import styles from './Header.module.css';

/** Every header status shares one cell, sized by the longest, so the button keeps its width. */
const STATUS_SPACERS = ['Disconnected', 'Update failed', 'Connecting…', 'Restarting…'];

/** Condense past 24px; moving ≥6px down past 24px hides the header, any ≥6px up brings it back. */
const CONDENSE_AT = 24;
const SCROLL_STEP = 6;

interface HeaderProps {
  deviceName: string;
  /** Read only in the header: it changes with every write (busy). */
  status: ReadonlySignal<{ long: string; short: string }>;
  /** Read only inside the gauge, so a new sample redraws the gauge and not the whole page. */
  fps: ReadonlySignal<readonly number[]>;
  markRef?: Ref<SVGSVGElement>;
  settingsOpen: boolean;
  deviceRef?: Ref<HTMLButtonElement>;
  settingsRef?: Ref<HTMLButtonElement>;
  onHome: () => void;
  onDevice: () => void;
  onSettings: () => void;
}

function useCondensedHeader(): boolean {
  const [condensed, setCondensed] = useState(() => scrollY > CONDENSE_AT);
  useEffect(() => {
    const root = document.documentElement;
    let last = scrollY;
    const onScroll = () => {
      const y = scrollY;
      setCondensed(y > CONDENSE_AT);
      if (Math.abs(y - last) < SCROLL_STEP) return;
      root.classList.toggle('hd-hidden', y > last && y > CONDENSE_AT);
      last = y;
    };
    addEventListener('scroll', onScroll, { passive: true });
    return () => { removeEventListener('scroll', onScroll); root.classList.remove('hd-hidden'); };
  }, []);
  return condensed;
}

export function Header({ deviceName, status: statusSignal, fps, markRef, settingsOpen, deviceRef, settingsRef, onHome, onDevice, onSettings }: HeaderProps) {
  const condensed = useCondensedHeader();
  const status = statusSignal.value;
  // A hidden header must not hide a focused button.
  const reveal = () => document.documentElement.classList.remove('hd-hidden');
  return (
    <header class={[styles.header, condensed && styles.condensed].filter(Boolean).join(' ')} onFocusIn={reveal}>
      <h1 class={styles.title}>
        {/* The whole lockup, tagline included, is the home button. */}
        <button type="button" class={styles.home} aria-label="KMMX Control Panel, go to Face" onClick={onHome}>
          <span class={styles.lockup}>
            <Mark class={styles.mark} svgRef={markRef} />
            <span data-boot class={styles.brand}><Logo class={styles.logo} /><i class={styles.light} /></span>
          </span>
          <span class={styles.tagline} aria-hidden="true" data-boot>Control Panel</span>
        </button>
      </h1>
      <div class="flex items-center gap-2.5">
        <button ref={deviceRef} type="button" class={styles.device} aria-haspopup="dialog" aria-label={deviceName + ' · ' + status.long} onClick={onDevice} data-boot>
          <SignalBars />
          <span class={styles.name}>
            <b>{deviceName}</b>
            <span class={styles.statusSlot + ' ' + styles.slot}>
              <small>{status.short}</small>
              {STATUS_SPACERS.map(text => <small key={text} aria-hidden="true">{text}</small>)}
            </span>
          </span>
          <FpsGauge fps={fps} />
        </button>
        <button ref={settingsRef} type="button" class={styles.settings} aria-label="Settings" aria-controls="settings-page" aria-expanded={settingsOpen} onClick={onSettings} data-boot>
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

/** FPS line for the last 40 samples over 30–66 fps, widened to fit readings outside it, and the latest reading ("—" with no data). */
function FpsGauge({ fps }: { fps: ReadonlySignal<readonly number[]> }) {
  const history = fps.value;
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
      const step = w / 39, recent = history.slice(-40), offset = w - (recent.length - 1) * step;
      // 30–66 fps suits a 60 fps display; readings outside it widen the window (6 fps margin, 36 fps span at least) instead of pinning to the edge.
      const hi = Math.max(66, Math.max(...recent) + 6), lo = Math.max(0, Math.min(hi - 36, Math.min(...recent) - 6));
      const level = (fps: number) => (fps - lo) / (hi - lo);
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
