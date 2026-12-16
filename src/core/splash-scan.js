// Full-screen LED scan behind the splash: pairing progress drawn as a dot-matrix panel,
// with the boot log underneath. Driven by updateProgress() in app.js and log() calls in ble.js.

// The progress steps connectToDevice() and startBLE() report, in order.
export const STEPS = [30, 50, 65, 75, 90, 100];

export function stageFor(percent, text = '') {
  if (/cancel/i.test(text)) return 'cancel';
  if (/bluetooth off/i.test(text)) return 'off';
  if (/fail|blocked/i.test(text)) return 'fail';
  if (/^retrying/i.test(text)) return 'retry';
  if (percent >= 100) return 'done';
  if (percent >= 65) return 'load';
  if (percent >= 50) return 'connect';
  return percent > 0 ? 'search' : 'idle';
}

export const nextStep = percent => STEPS.find(step => step > percent) ?? percent;

// The two halves of asset/svg/control-icon.svg (viewBox 0 0 152 137; strokes span x 20.9–131, y 19–115).
const LOGO = {
  white: 'M20.87 112.85 83.67 19v93.85L64.93 83.36l-44.06 29.49z',
  pink: 'M130.96 115 90.48 59.84v54.32l18.39-12.65L130.96 115z',
};
// 5×7 dot font, just the letters "TAP TO PAIR" and "BLUETOOTH OFF" need.
const FONT = {
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
};
const PINK_COLOR = '#ff446c', GREY = '#8a8a95';
const FAIL_HOLD_MS = 2500, CANCEL_MS = 1200, SLOW_MS = 8000, LEAVE_FADE_MS = 200, LEAVE_MS = 650, FLY_DELAY_MS = 500, FLY_MS = 600, FADE_AT_MS = 1050, HIDE_AT_MS = 1450;

const clamp = v => Math.max(0, Math.min(1, v)), ease = v => v * v * (3 - 2 * v), lerp = (a, b, v) => a + (b - a) * v;
const hash = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
// Device names and error messages end up in the log, so never trust them as markup.
const escapeHTML = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export function createSplashScan(splash, { vibrate = () => {} } = {}) {
  const cv = splash?.querySelector('.splash-scan'), log = splash?.querySelector('.splash-log');
  if (!cv || !log) return null;
  const ctx = cv.getContext('2d');
  const grid = document.createElement('canvas'), g = grid.getContext('2d');
  const off = document.createElement('canvas'), o = off.getContext('2d', { willReadFrequently: true });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  let C = 0, R = 0, P = 0, ox = 0, oy = 0, ratio = 1, w = 0, h = 0, ls = 1;
  let WHITE, PINK, TEXT, OFF_TEXT, seed, ghost, BP, BW, drawn = [], leave = [];
  let stage = 'idle', percent = 0, stageStart = performance.now(), fill = 0, failLine = 0, cancelFrom = 0, unsupported = false;
  let outdated = false, nudgeAt = -1e9, slowTimer = 0;
  let holdTimer = 0, target = null, handoffAt = 0, frame = 0, last = performance.now();
  let lines = [], typeAcc = 0, rendered = '', runStart = performance.now();

  // Rasterise onto however many dots the screen has, the way a bitmap lands on the panel.
  function raster(paint) {
    off.width = C; off.height = R; // also resets the transform
    paint();
    const d = o.getImageData(0, 0, C, R).data, m = new Float32Array(C * R);
    for (let i = 0; i < m.length; i++) m[i] = Math.min(1, d[i * 4 + 3] / 255 * 1.6);
    return m;
  }
  const logo = path => raster(() => {
    o.translate(C / 2, R * .4); o.scale(ls, ls); o.translate(-75.9, -67);
    o.strokeStyle = '#fff'; o.miterLimit = 10;
    o.lineWidth = Math.max(3, 1.8 / ls); // the SVG's 3-unit stroke, but never thinner than ~2 dots
    o.stroke(new Path2D(path));
  });
  function text(str) {
    const width = row => row.length * 6 - 1, cut = str.lastIndexOf(' ');
    const rows = width(str) <= C * .8 ? [str] : [str.slice(0, cut), str.slice(cut + 1)];
    const k = Math.max(1, Math.min(3, Math.floor(C * .7 / Math.max(...rows.map(width)))));
    // Centred low on the screen, where a thumb rests, rather than on the logo's spot.
    const m = new Float32Array(C * R), top = Math.round(R * .6 - (rows.length * 9 - 2) * k / 2);
    rows.forEach((row, j) => {
      const left = Math.round((C - width(row) * k) / 2);
      [...row].forEach((ch, n) => FONT[ch]?.forEach((bits, gy) => [...bits].forEach((bit, gx) => {
        if (bit !== '1') return;
        for (let a = 0; a < k * k; a++) {
          const x = left + (n * 6 + gx) * k + a % k, y = top + (j * 9 + gy) * k + (a / k | 0);
          if (x >= 0 && x < C && y >= 0 && y < R) m[y * C + x] = 1;
        }
      })));
    });
    return m;
  }
  function resize() {
    w = cv.clientWidth; h = cv.clientHeight; ratio = Math.min(2, devicePixelRatio);
    P = Math.max(5, Math.min(12, Math.round(Math.min(w, h) / 70)));
    C = Math.floor(w / P); R = Math.floor(h / P);
    ox = (w - C * P) / 2; oy = (h - R * P) / 2;
    cv.width = grid.width = Math.round(w * ratio); cv.height = grid.height = Math.round(h * ratio);
    // Unlit dots never change, so draw them once and blit them each frame.
    g.setTransform(ratio, 0, 0, ratio, ox * ratio, oy * ratio);
    g.fillStyle = PINK_COLOR; g.globalAlpha = .05;
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) g.fillRect(x * P + 1, y * P + 1, P - 2, P - 2);
    ls = Math.min(C * .5 / 110, R * .42 / 96);
    WHITE = logo(LOGO.white); PINK = logo(LOGO.pink); TEXT = text('TAP TO PAIR'); OFF_TEXT = text('BLUETOOTH OFF');
    seed = Float32Array.from({ length: C * R }, Math.random);
    ghost = new Float32Array(C * R); BP = new Float32Array(C * R); BW = new Float32Array(C * R);
  }

  function addLine(msg, extra) {
    const time = ((performance.now() - runStart) / 1000).toFixed(2).padStart(5, '0');
    lines.push({ text: `[${time}] ${msg}`, typed: 0, ...extra });
  }
  function renderLog() {
    const shown = lines.slice(-8);
    const html = shown.map((l, i) =>
      `<div class="${l.hint ? 'hint' : l.warn ? 'warn' : l.status === 'ERR' ? 'err' : l.final ? 'fin' : ''}">${escapeHTML(l.text.slice(0, l.typed))}` +
      (l.status ? `  <em>${l.status}</em>` : i === shown.length - 1 && !l.final && !l.hint ? '<b>▌</b>' : '') + '</div>').join('');
    if (html !== rendered) log.innerHTML = rendered = html;
  }

  // On failure the fill collapses: its dots drop to the bottom like sand and fade out.
  function drawSand(ts) {
    const fade = 1 - clamp((ts - 1.4) / 1);
    if (fade <= 0) return;
    ctx.fillStyle = GREY;
    for (let y = 0; y < R; y++) {
      const pos = R - 1 - y;
      if (pos >= failLine) continue;
      for (let x = 0; x < C; x++) {
        const i = y * C + x;
        if (seed[i] < .4) continue;
        const fall = Math.max(0, ts - hash(i) * .5 - pos / R * .3);
        const ny = Math.min(R - 1 - Math.floor(hash(i * 1.7) * 2), Math.round(y + fall * fall * R * 1.8));
        ctx.globalAlpha = .32 * fade * (ny >= R - 2 ? .6 : 1);
        ctx.fillRect(x * P + 1, ny * P + 1, P - 2, P - 2);
      }
    }
  }
  // Continue offline: whatever is lit drops off the bottom while the splash fades.
  function drawLeave(ts) {
    for (const [buf, color] of leave) {
      ctx.fillStyle = color;
      for (let i = 0; i < buf.length; i++) {
        if (buf[i] < .02) continue;
        const fall = Math.max(0, ts - hash(i) * .15), y = (i / C | 0) + fall * fall * R * 4;
        if (y >= R) continue;
        ctx.globalAlpha = Math.min(1, buf[i]) * (1 - clamp(ts / .6));
        ctx.fillRect(i % C * P + 1, y * P + 1, P - 2, P - 2);
      }
    }
  }
  // On connect the logo's dots fly into the header's logo, handing the splash over to the panel.
  function drawFly(u, glow) {
    const cr = cv.getBoundingClientRect(), ir = target.getBoundingClientRect();
    const kx = ir.width / 152, ky = ir.height / 137;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const [mask, color] of [[PINK, PINK_COLOR], [WHITE, '#fff']]) {
      ctx.fillStyle = color;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i] < .02) continue;
        const x = i % C, y = i / C | 0, v = ease(clamp(u * 1.3 - hash(i) * .3));
        const lx = (x + .5 - C / 2) / ls + 75.9, ly = (y + .5 - R * .4) / ls + 67; // dot centre in SVG units
        const size = lerp(P - 2, Math.max(1, kx / ls), v);
        ctx.globalAlpha = Math.min(1, mask[i] * glow);
        ctx.fillRect(lerp(ox + x * P + P / 2, ir.left - cr.left + lx * kx, v) - size / 2,
                     lerp(oy + y * P + P / 2, ir.top - cr.top + ly * ky, v) - size / 2, size, size);
      }
    }
  }

  function draw(now, dt) {
    const still = reduce.matches;
    const t = still ? .6 : now / 1000, ts = still ? 1 : (now - stageStart) / 1000;
    for (typeAcc += dt; typeAcc > .022; typeAcc -= .022) {
      const l = lines.find(l => l.typed < l.text.length);
      if (!l) { typeAcc = 0; break; }
      l.typed++;
    }
    if (still) lines.forEach(l => { l.typed = l.text.length; });
    renderLog();

    if (cv.clientWidth !== w || cv.clientHeight !== h) resize();
    if (!C || !R) return;
    if (stage === 'leave') {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(grid, 0, 0);
      ctx.setTransform(ratio, 0, 0, ratio, ox * ratio, oy * ratio);
      drawLeave(ts);
      ctx.globalAlpha = 1;
      return;
    }
    let goal = 0;
    if (stage === 'retry') goal = percent / 100 * .82; // the link dropped, so the fill drains a little
    // Creep towards the next step without reaching it, so a slow step never looks stuck.
    else if (stage === 'connect' || stage === 'load') goal = (percent + (nextStep(percent) - percent) * .85 * (1 - Math.exp(-ts / 1.6))) / 100;
    else if (stage === 'done') goal = 1;
    else if (stage === 'fail') goal = fill;
    fill += (goal - fill) * (still ? 1 : Math.min(1, dt * 3));

    const s = stage, dim = s === 'fail' || s === 'off' || (s === 'idle' && unsupported);
    const scanY = (Math.sin(t * 1.2) * .5 + .5) * (R - 1), line = fill * R, band = Math.max(4, R / 12);
    const k = Math.floor(t * 14), tearY = hash(k * 3.7) < .6 ? Math.floor(hash(k * 9.1) * R) : -1;
    const pulse = .92 + .08 * Math.sin(t * 3);
    const fly = target ? ease(clamp((now - handoffAt - FLY_DELAY_MS) / FLY_MS)) : 0;
    for (let y = 0; y < R; y++) {
      const pos = R - 1 - y; // counted from the bottom
      // Retry glitch: some rows jump sideways for a frame, leaving a gap at one edge.
      const shift = s === 'retry' && hash(y * 7.3 + k * 13.1) > .86 ? Math.round((hash(y + k * 5.3) - .5) * C * .2) : 0;
      for (let x = 0; x < C; x++) {
        const i = y * C + x;
        let bp = 0, bw = 0, sweep = 0;
        if (s === 'idle') {
          if (unsupported) { bp = PINK[i] * .35; bw = WHITE[i] * .35; }
          else { bp = .25 * clamp(ts / .6) * Math.exp(-((pos - scanY) ** 2) / band); bw = TEXT[i] * (.7 + .25 * Math.sin(t * 3)); }
        } else if (s === 'off') {
          // A dim grey logo with BLUETOOTH OFF breathing under it, until the adapter comes back.
          bp = PINK[i] * .3; bw = Math.max(WHITE[i] * .3, OFF_TEXT[i] * (.55 + .15 * Math.sin(t * 2)));
        } else if (s === 'cancel') {
          // The scan line drops off the bottom and fades, then TAP TO PAIR sparkles back in dot by dot.
          const drop = ease(clamp(ts / .5)), y0 = lerp(cancelFrom, -band, drop);
          bp = .7 * (1 - drop * .6) * Math.exp(-((pos - y0) ** 2) / band);
          bw = TEXT[i] * (.7 + .25 * Math.sin(t * 3)) * clamp((ts - .45 - seed[i] * .35) / .3);
        } else if (s === 'search') {
          sweep = Math.exp(-((pos - scanY) ** 2) / band);
          bp = .7 * sweep * (.45 + .55 * (.5 + .5 * Math.sin(seed[i] * 40 + t * 5)));
        } else if (s === 'connect' || s === 'load') {
          const filled = pos < line;
          bp = (filled ? .05 + .13 * (.5 + .5 * Math.sin(seed[i] * 40 + t * 5)) : 0) + .75 * Math.exp(-((pos - line) ** 2) / 2);
          if (s === 'load' && filled) { bp = Math.max(bp, PINK[i] * .72); bw = WHITE[i] * .72; }
        } else if (s === 'retry') {
          const sx = x - shift;
          if (sx >= 0 && sx < C) {
            const shimmer = .5 + .5 * Math.sin(seed[y * C + sx] * 40 + t * 5);
            bp = (pos < line ? .08 + .14 * shimmer + (shift ? .14 : 0) : 0) + .6 * Math.exp(-((pos - line) ** 2) / 2);
          }
          if (y === tearY && hash(x * 1.3 + k) > .3) bw = .55;
        } else if (s === 'done') {
          if (!fly) { bp = Math.max(ts < .12 ? .45 : 0, PINK[i] * pulse); bw = WHITE[i] * pulse; } // a flash, then the logo at full
        } else { bp = PINK[i] * .55; bw = WHITE[i] * .55; }
        // Where the scan has passed, the logo keeps a fading afterglow until it connects.
        ghost[i] = s === 'search' ? Math.max(ghost[i] - dt * .22, sweep) : Math.max(0, ghost[i] - dt * (s === 'cancel' ? 1.5 : .22));
        if (s !== 'idle' && s !== 'done' && s !== 'fail' && s !== 'off' && ghost[i] > .02) {
          bp = Math.max(bp, PINK[i] * ghost[i] * .45); bw = Math.max(bw, WHITE[i] * ghost[i] * .45);
        }
        BP[i] = bp; BW[i] = bw;
      }
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(grid, 0, 0);
    // A tap while busy jolts the lit dots sideways for a moment.
    const jolt = clamp(1 - (now - nudgeAt) / 300), dx = Math.sin((now - nudgeAt) / 18) * jolt * P * .9;
    ctx.setTransform(ratio, 0, 0, ratio, (ox + dx) * ratio, oy * ratio);
    // Amber marks a retry, or a connection to firmware that lacks features.
    const accent = s === 'retry' || (s === 'done' && outdated) ? '#ffbd86' : dim ? '#b4b4be' : '#fff';
    drawn = [[BP, dim ? GREY : PINK_COLOR], [BW, accent]];
    for (const [buf, color] of drawn) {
      ctx.fillStyle = color;
      for (let i = 0; i < buf.length; i++) {
        if (buf[i] < .02) continue;
        ctx.globalAlpha = Math.min(1, buf[i]);
        ctx.fillRect(i % C * P + 1, (i / C | 0) * P + 1, P - 2, P - 2);
      }
    }
    if (s === 'fail') drawSand(ts);
    if (fly) drawFly(fly, pulse);
    ctx.globalAlpha = 1;
  }

  function tick(now) {
    const dt = Math.min(.05, Math.max(0, now - last) / 1000);
    last = now;
    draw(now, dt);
    // With reduced motion every frame is the same, so draw once per change.
    frame = reduce.matches ? 0 : requestAnimationFrame(tick);
  }
  function start() {
    if (frame || splash.style.display === 'none') return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(holdTimer);
    clearTimeout(slowTimer);
  }

  const api = {
    progress(p, text = '') {
      if (splash.style.display === 'none') return;
      const next = stageFor(p, text);
      if (/bluetooth on/i.test(text) && stage !== 'off') return; // only news when it was off
      clearTimeout(holdTimer);
      if (next === stage && p === percent) return;
      const now = performance.now();
      // Callers reset to 0 straight after a failure or cancel, so let it play out first.
      const hold = stage === 'fail' ? FAIL_HOLD_MS : stage === 'cancel' ? CANCEL_MS : 0;
      if (next === 'idle' && now - stageStart < hold) {
        holdTimer = setTimeout(() => api.progress(p, text), hold - (now - stageStart));
        return;
      }
      // Bluetooth off stays up until the adapter comes back or a new attempt starts.
      if (stage === 'off' && next === 'idle' && !text) return;
      if (next === 'idle') {
        if (stage === 'search') lines = []; // nothing found or the chooser was closed: start clean
        else if (stage === 'off' && text) { addLine(text, { final: true }); vibrate('light'); }
      } else {
        if (stage === 'idle' || stage === 'fail' || stage === 'cancel' || stage === 'off') { // a new attempt
          lines = []; runStart = now; fill = 0; ghost?.fill(0); outdated = false;
        }
        const open = lines.findLast(l => l.step && !l.status);
        if (open) { open.status = next === 'retry' || next === 'fail' || next === 'off' ? 'ERR' : next === 'cancel' ? '--' : 'ok'; open.typed = open.text.length; }
        addLine(text || next, { step: true, final: ['done', 'fail', 'cancel', 'off'].includes(next) });
      }
      if (next === 'fail') {
        failLine = fill * R;
        const hint = /blocked/i.test(text) ? '> allow Bluetooth for this site in browser settings' : '> tap to try again';
        lines.push({ text: hint, typed: 0, hint: true });
        vibrate('error');
      }
      if (next === 'off') {
        lines.push({ text: '> turn Bluetooth on to pair', typed: 0, hint: true });
        vibrate('error');
      }
      if (next === 'done') vibrate('success');
      if (next === 'cancel') {
        cancelFrom = (Math.sin(now / 1000 * 1.2) * .5 + .5) * (R - 1); // where the scan line was
        vibrate('light');
        holdTimer = setTimeout(() => api.progress(0), CANCEL_MS); // nothing else follows a cancel from the splash tap
      }
      clearTimeout(slowTimer);
      if (next === 'connect' || next === 'load' || next === 'retry') {
        slowTimer = setTimeout(() => api.log('still waiting on the suit...'), SLOW_MS);
      }
      stage = next; percent = p; stageStart = now;
      start();
    },
    // Extra detail for the log, such as the device name or why a step failed.
    log(message, { warn = false } = {}) {
      if (splash.style.display === 'none' || !message) return;
      addLine(String(message), warn ? { warn } : undefined);
      if (warn) outdated = true;
      start();
    },
    // A tap while an attempt is running: acknowledge it without starting another.
    nudge() {
      if (stage === 'done' || stage === 'leave') return;
      vibrate('light');
      nudgeAt = performance.now();
      start();
    },
    dismiss(done) {
      if (reduce.matches || !C || splash.style.display === 'none') { done(); stop(); return; }
      leave = drawn.map(([buf, color]) => [buf.slice(), color]);
      stage = 'leave'; stageStart = performance.now();
      clearTimeout(holdTimer); clearTimeout(slowTimer);
      splash.style.pointerEvents = 'none'; // a tap now must not start pairing
      start();
      setTimeout(() => splash.classList.add('handoff'), LEAVE_FADE_MS);
      setTimeout(() => { done(); stop(); splash.classList.remove('handoff'); }, LEAVE_MS);
    },
    unsupported() {
      unsupported = true;
      start();
    },
    handoff(icon, done) {
      if (reduce.matches || !icon) { done(); stop(); return; }
      target = icon; handoffAt = performance.now();
      start();
      setTimeout(() => splash.classList.add('handoff'), FADE_AT_MS);
      setTimeout(() => { done(); stop(); splash.classList.remove('handoff'); target = null; }, HIDE_AT_MS);
    },
    stop,
  };
  start();
  return api;
}
