import { MARK_DOTS, type MarkDot } from '../../components/ui/Wordmark';
import { PAIRING_STEPS, type PairingStage } from '../../state/pairing';

// Full-screen LED field behind the pairing splash (src/core/splash-scan.js in the live app, ported from the
// mockup). Dot size follows the screen. It owns its animation frames; nothing here goes into shared state.

const PINK = '#ff446c';
/** Logo centre (x, y) and width as fractions of the field: [phone, desktop ≥900]. */
const LAYOUT = [[.5, .4, .34], [.74, .46, .5]] as const;
const LOGO = { white: 'M20.87 112.85 83.67 19v93.85L64.93 83.36l-44.06 29.49z', pink: 'M130.96 115 90.48 59.84v54.32l18.39-12.65L130.96 115z' };
export const FLY_DELAY = 500;
export const FLY_MS = 700;

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => v * v * (3 - 2 * v);
const lerp = (a: number, b: number, v: number) => a + (b - a) * v;
const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const nextStep = (p: number) => PAIRING_STEPS.find(s => s > p) ?? p;

interface FlyingDot { i: number; x: number; y: number; a: number; pink: boolean; to: MarkDot }

export interface LedField {
  /** A new pairing stage or percentage. */
  setProgress(stage: PairingStage, percent: number): void;
  /** A tap while pairing jolts the lit dots: acknowledged, nothing new started. */
  nudge(): void;
  /** Fly the logo's dots into the header mark, starting `delay` ms from now. */
  fly(delay: number): void;
  dispose(): void;
}

export function createLedField(cv: HTMLCanvasElement, markBox: () => DOMRect | null): LedField {
  const ctx = cv.getContext('2d');
  const grid = document.createElement('canvas'), g = grid.getContext('2d');
  const off = document.createElement('canvas'), o = off.getContext('2d', { willReadFrequently: true });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let stage: PairingStage = 'idle', percent = 0, stageAt = performance.now();
  let flyAt = 0, flight: FlyingDot[] | null = null, lcx = 0, lcy = 0, lsc = 1;
  let C = 0, R = 0, pitch = 0, ox = 0, oy = 0, ratio = 1, w = 0, h = 0;
  let W = new Float32Array(0), P = new Float32Array(0), seed = new Float32Array(0), ghost = new Float32Array(0);
  let BP = new Float32Array(0), BW = new Float32Array(0);
  let fill = 0, nudgeAt = -1e9, raf = 0, last = performance.now(), disposed = false;

  function logo(path: string, lx: number, ly: number, ls: number) {
    off.width = C; off.height = R;
    const m = new Float32Array(C * R);
    if (!o) return m;
    o.translate(lx, ly); o.scale(ls, ls); o.translate(-75.9, -67);
    o.strokeStyle = '#fff'; o.lineJoin = 'round'; o.lineWidth = Math.max(3, 1.8 / ls); o.stroke(new Path2D(path));
    const d = o.getImageData(0, 0, C, R).data;
    for (let i = 0; i < m.length; i++) m[i] = Math.min(1, (d[i * 4 + 3] ?? 0) / 255 * 1.6);
    return m;
  }

  function resize() {
    w = innerWidth; h = innerHeight; ratio = Math.min(2, devicePixelRatio);
    pitch = Math.max(5, Math.min(12, Math.round(Math.min(w, h) / 70)));
    C = Math.floor(w / pitch); R = Math.floor(h / pitch); ox = (w - C * pitch) / 2; oy = (h - R * pitch) / 2;
    cv.width = grid.width = Math.round(w * ratio); cv.height = grid.height = Math.round(h * ratio);
    // Unlit dots never change, so draw them once and blit them each frame.
    if (g) {
      g.setTransform(ratio, 0, 0, ratio, ox * ratio, oy * ratio); g.fillStyle = PINK; g.globalAlpha = .06;
      for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) g.fillRect(x * pitch + 1, y * pitch + 1, pitch - 2, pitch - 2);
    }
    const layout = LAYOUT[w >= 900 ? 1 : 0];
    let fx: number = layout[0];
    const [, fy, fs] = layout;
    // Desktop: share the panel's 1140px column, centring the logo between the log column and the right margin.
    if (w >= 900) { const edge = Math.max(20, (w - 1140) / 2); fx = (edge + Math.min(560, w * .46) + 48 + w - edge) / 2 / w; }
    lcx = C * fx; lcy = R * fy; lsc = Math.min(C, R) * fs / 110;
    W = logo(LOGO.white, lcx, lcy, lsc); P = logo(LOGO.pink, lcx, lcy, lsc);
    flight = null;
    seed = Float32Array.from({ length: C * R }, Math.random);
    ghost = new Float32Array(C * R); BP = new Float32Array(C * R); BW = new Float32Array(C * R);
  }

  function draw(now: number, dt: number) {
    if (innerWidth !== w || innerHeight !== h) resize();
    if (!C || !R || !ctx) return;
    const still = reduced.matches, t = still ? .6 : now / 1000, ts = still ? 9 : (now - stageAt) / 1000, s = stage;
    // Creep towards the next step without reaching it, so a slow step never looks stuck.
    const goal = s === 'done' ? 1 : s === 'connect' || s === 'load' ? (percent + (nextStep(percent) - percent) * .85 * (1 - Math.exp(-ts / 1.6))) / 100 : 0;
    fill += (goal - fill) * (still ? 1 : Math.min(1, dt * 3));
    const scanY = still ? R * .5 : (Math.sin(t * 1.2) * .5 + .5) * (R - 1), line = fill * R, band = Math.max(4, R / 12);
    const pulse = .92 + .08 * Math.sin(t * 3), breath = .8 + .2 * Math.sin(t * 2);
    for (let y = 0; y < R; y++) {
      const pos = R - 1 - y; // counted from the bottom
      for (let x = 0; x < C; x++) {
        const i = y * C + x;
        const p = P[i] ?? 0, wh = W[i] ?? 0;
        let bp = 0, bw = 0, sweep = 0;
        if (s === 'idle') { bp = Math.max(p * .5 * breath, .25 * clamp(ts / .6) * Math.exp(-((pos - scanY) ** 2) / band)); bw = wh * .5 * breath; }
        else if (s === 'search') { sweep = Math.exp(-((pos - scanY) ** 2) / band); bp = .7 * sweep * (.45 + .55 * (.5 + .5 * Math.sin((seed[i] ?? 0) * 40 + t * 5))); }
        else if (s === 'done') { if (!flyAt) { bp = Math.max(ts < .12 ? .45 : 0, p * pulse); bw = wh * pulse; } }
        else {
          const filled = pos < line;
          bp = (filled ? .05 + .13 * (.5 + .5 * Math.sin((seed[i] ?? 0) * 40 + t * 5)) : 0) + .75 * Math.exp(-((pos - line) ** 2) / 2);
          if (s === 'load' && filled) { bp = Math.max(bp, p * .72); bw = wh * .72; }
        }
        // Where the scan has passed, the logo keeps a fading afterglow.
        const glow = ghost[i] ?? 0;
        ghost[i] = s === 'search' ? Math.max(glow - dt * .22, sweep) : Math.max(0, glow - dt * .22);
        const after = ghost[i] ?? 0;
        if ((s === 'search' || s === 'connect') && after > .02) { bp = Math.max(bp, p * after * .45); bw = Math.max(bw, wh * after * .45); }
        BP[i] = bp; BW[i] = bw;
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(grid, 0, 0);
    const jolt = still ? 0 : clamp(1 - (now - nudgeAt) / 300), dx = Math.sin((now - nudgeAt) / 18) * jolt * pitch * .9;
    ctx.setTransform(ratio, 0, 0, ratio, (ox + dx) * ratio, oy * ratio);
    for (const [buf, color] of [[BP, PINK], [BW, '#fff']] as const) {
      ctx.fillStyle = color;
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i] ?? 0;
        if (v >= .02) { ctx.globalAlpha = Math.min(1, v); ctx.fillRect(i % C * pitch + 1, (i / C | 0) * pitch + 1, pitch - 2, pitch - 2); }
      }
    }
    if (flyAt) drawFly(clamp((now - flyAt) / FLY_MS), pulse);
    ctx.globalAlpha = 1;
  }

  // Each lit logo dot is paired with the nearest dot of its colour in the header mark (11 × 9 dots of the same logo).
  function plan(): FlyingDot[] {
    const dots: FlyingDot[] = [];
    for (const [mask, pink] of [[P, true], [W, false]] as const) {
      for (let i = 0; i < mask.length; i++) {
        const a = mask[i] ?? 0;
        if (a < .02) continue;
        const x = i % C, y = i / C | 0;
        // Dot centre in the SVG's units, then in the mark's 11 × 9 grid (the strokes span x 20.9–131, y 19–115).
        const mx = ((x + .5 - lcx) / lsc + 75.9 - 20.9) / 110.1 * 11, my = ((y + .5 - lcy) / lsc + 67 - 19) / 96 * 9;
        let best = MARK_DOTS[0]!, d = Infinity;
        for (const m of MARK_DOTS) if (m.pink === pink) { const e = (m.x - mx) ** 2 + (m.y - my) ** 2; if (e < d) { d = e; best = m; } }
        dots.push({ i, x, y, a, pink, to: best });
      }
    }
    return dots;
  }

  function drawFly(u: number, glow: number) {
    const box = markBox();
    if (!box || !ctx) return;
    flight ??= plan();
    const k = Math.min(box.width / 11, box.height / 9);
    const left = box.left + (box.width - 11 * k) / 2, top = box.top + (box.height - 9 * k) / 2;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const { i, x, y, a, pink, to } of flight) {
      const v = ease(clamp(u * 1.3 - hash(i) * .3)), size = lerp(pitch - 2, 2 * to.r * k, v);
      ctx.fillStyle = pink ? PINK : '#fff';
      ctx.globalAlpha = lerp(Math.min(1, a * glow), 1, v);
      ctx.beginPath();
      // Square LEDs round off into the mark's dots as they land.
      ctx.roundRect(lerp(ox + x * pitch + pitch / 2, left + to.x * k, v) - size / 2, lerp(oy + y * pitch + pitch / 2, top + to.y * k, v) - size / 2, size, size, size / 2 * v);
      ctx.fill();
    }
  }

  function tick(now: number) {
    const dt = Math.min(.05, Math.max(0, now - last) / 1000);
    last = now;
    draw(now, dt);
    // With reduced motion every frame is the same, so draw once per change.
    raf = reduced.matches || disposed ? 0 : requestAnimationFrame(tick);
  }
  function kick() {
    if (!raf && !disposed) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }
  addEventListener('resize', kick);
  reduced.addEventListener('change', kick);
  kick();

  return {
    setProgress(nextStage, nextPercent) {
      // A new run starts from an empty field.
      if (stage === 'idle' && nextStage !== 'idle') { fill = 0; ghost.fill(0); }
      stage = nextStage; percent = nextPercent; stageAt = performance.now();
      kick();
    },
    nudge() { nudgeAt = performance.now(); kick(); },
    fly(delay) { flyAt = performance.now() + delay; kick(); },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      raf = 0;
      removeEventListener('resize', kick);
      reduced.removeEventListener('change', kick);
    },
  };
}
