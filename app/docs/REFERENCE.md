# Reference: `mockups/nothing-mockup.html`

Spec for porting the mockup (180 KB, single file, last changed 2026-12-17). Line numbers refer to that file. The mockup is never edited; if it changes, update this record first.

## Comparison conditions

| Setting | Value |
| --- | --- |
| Viewports (CSS px) | 360×800, 390×844, 768×1024, 1440×900 |
| Breakpoint checks | Each side of 360, 420, 500, 560, 760/761, 820, 899/900, 1020 (see Breakpoints) |
| Device pixel ratio | 1 for baselines (canvases scale by `devicePixelRatio`; splash caps it at 2) |
| Motion | `prefers-reduced-motion: reduce` for screenshots; a separate run at normal motion for timing |
| Fonts | Doto, Space Grotesk, Space Mono from `mockups/fonts` (wait for `document.fonts.ready`) |
| Randomness | `Math.random` drives sparkle mask order, Shuffle, Spin, lip meter, FPS dips, splash seeds. Freeze it in tests only |
| Colour scheme | `color-scheme: dark`; `theme-color` `#101014`; `viewport-fit=cover` |

## Design tokens (`:root`, l.13)

| Token | Value | Token | Value |
| --- | --- | --- | --- |
| `--paper` | `#ffffff` | `--accent` | `#ff446c` |
| `--ink` | `#0b0b0c` | `--accent-dark` | `#cb2040` (selection text) |
| `--base` | `#101014` (page) | `--line` | `#ffffff20` |
| `--tile` | `#16161a` | `--raised` | `#ffffff12` |
| `--card` | `#0b0b0e` | `--gap` | 14px (10px ≤1020) |
| `--soft` | `#c6c6c6` | `--radius` | 28px (23px ≤500) |
| `--muted` | `#606060` | `--inner` / `--inner-sm` | 16px / 10px |
| `--heading` | Doto 900 | `--body` | Space Grotesk, 16px/1.35 |
| `--mono` | Space Mono | `--hd` | 64px header allowance, 0 when hidden |

Other fixed colours: warn text `#ffbd86`; splash log `#a3a1b2`; dialog buttons `#303035`; option off `#252529`; switch row `#222226`; splash offline button `#24242a`; selected colour palette `#39202b` with accent border.

## Screen states

| State | Shown when | Notes |
| --- | --- | --- |
| Splash · idle | Launch (always) | Full-screen fixed overlay (z 20), `.wrap` is `inert` and `boot-pre`. Title "Tap to pair". Connect is autofocused |
| Splash · search / connect / load / done | After Connect or a tap on the LED field | Buttons disabled; Connect label "Pairing…", then "Connected" |
| Splash unsupported note | `!('bluetooth' in navigator)` | Accent alert under the status; simulator still works |
| Face page (`main`) | After splash | Header, dashboard (preview + quick settings), library |
| Face · slot machine | Slots pressed | Caption "Slot machine", readout hidden, Spin button shown, face shows 3 digits |
| Face · quick edit | Quick Edit pressed | Tiles wiggle, remove buttons, tray of hidden tiles |
| Face · mouth + lip sync on | Mode Mouth and `#sync` pressed | Mouth grid disabled, no tile pressed, readout mouth "Lip sync" |
| Settings · list (≤760 only) | Settings opened on a phone | 2-column category tiles; Device is a full-width row; imprint footer at bottom |
| Settings · detail | Category chosen (always on >760) | Desktop: side nav + content; phone: crumb + title in bar, Previous/Next pager |
| Offline (`body.offline`) | Not connected | Logo dot grey and still, dashed gauge, bars dimmed, `#link-note` in Settings, Reconnect accent |
| Busy (`body.busy`) | Write or read in progress | Logo dot pulse 0.5 s |
| Loading (`body.loading`) | 700 ms after connect | Settings articles and tiles `inert`, opacity .5 |
| Write error (`body.write-error`) | Failed write | Header status and dialog status accent |
| Dialog `#info` | Device button | Device connection: name, status, signal matrix, Restart, Disconnect/Reconnect, Simulate demo |
| Dialog `#lost` | Demo "Lose connection" | "Device disconnected"; Refresh page / Reconnect (autofocus) |
| Dialog `#restart-confirm` | Restart in `#info` | Cancel (autofocus) / Restart |
| `#app-notice` toast | `notify()` | White, bottom centre, hides after 6000 ms; sits 64px higher when `#app-update` shows |
| `#app-update` button | Demo "Offer an update" | Accent, "Update ready — refresh panel"; click reloads |
| Maker note | 7 taps on Firmware commit | White card with GIF, focus to Close note |

## Connection model

Flags: `connected`, `paired`, `connecting`, `loading`, `restarting`, `busy`, `writeError`, `failNext`. Start: all false (splash, offline).

| Condition (first match) | `#status` / Device page | Header `#device small` |
| --- | --- | --- |
| !connected & connecting | Connecting… | Connecting… |
| !connected & restarting | Disconnected · restarting | Restarting… |
| !connected | Disconnected | Disconnected |
| loading | Reading settings… | Reading… |
| writeError | Update failed | Update failed |
| busy | Updating settings… | Updating… |
| else | Connected | Connected |

`#device` aria-label: `KMMX V4 · <status>`. `#link-note` text: loading "Reading settings from KMMX V4…", connecting "Connecting to KMMX V4…", else "Not connected. Changes won't reach the device until you reconnect."; Reconnect hidden while connected, connecting or restarting. `#connect` reads Disconnect/Reconnect and is disabled while restarting or connecting. Disconnect clears the FPS history.

## Transitions and timers

| Event | Sequence (ms) |
| --- | --- |
| Pairing run (cumulative from tap) | 0 → 30% "Searching..." · 1500 log `device: KMMX V4` · 1700 → 50% "Connecting..." · 2600 → 65% "Loading..." · 3300 → 75% "Syncing..." · 3800 log `read  15 characteristics` · 4000 → 90% "Reading..." · 4700 → 100% "Connected!" |
| Splash handoff (from 100%) | `finishConnect()` at 0 · `.flying` at 500 (info fades .25 s, dots fly 700 ms) · `.fading` + panel boot at 1200 (opacity .4 s) · splash hidden, `.wrap` not inert, focus `#main` at 1600. Reduced motion: `leaveSplash()` after 600 |
| Continue offline | `.wrap` not inert, panel boot, splash dissolves out (300 × .75 = 225), hidden, focus `#main` |
| `finishConnect` | connected + paired, loading true, busy/error cleared, vibrate success; loading false after 700 |
| `connectDevice` (Reconnect buttons, `#lost` Reconnect) | connecting true → `finishConnect` after 600 |
| Restart (confirmed) | disconnected + restarting → after 900 `connectDevice` (600) → loading (700) |
| Write (`wrote`) | Only when connected and not loading. busy true → after 450 busy false; if `failNext`: writeError, `failNext` cleared, vibrate error, notice "Couldn't update KMMX V4. Try the change again." |
| Lose connection (demo) | Close `#info`, disconnected, vibrate error, open `#lost` |
| Panel boot | Each block delay = clamp(top / innerHeight) × 800; `boot-power` 560 ms linear; classes cleared after 1500 |
| Notice | Hidden 6000 after last `notify()` |

Writes are triggered by: `change` events inside a settings article; clicks on `article [aria-pressed]` (except `#editScales`, zone buttons), `[data-reset]`, `#trigger-glitch`, quick tiles (except Lip sync and Head), library tiles incl. Shuffle, `#sync`, `#slots`, `#spin`.

Vibration (only after user activation): light 30 on every button click; success `[30,80,30]`; error `[50,120,50,120,50]`.

## Header

| Item | Behaviour |
| --- | --- |
| Home (logo) | On Face: scroll to top (smooth unless reduced). In Settings: leave Settings |
| Logo | KMMX dot wordmark (`--u` 2.8px; 104/45 ≤820; 91/45 ≤500; 2px condensed) + mark bitmap; red dot is the connection light (`pulse` 1.6 s) |
| Device button | Bars (4 dot columns 3/5/7/9 tall), name + status slot (cell sized by longest status), FPS gauge; opens `#info` |
| FPS gauge | Sample every 250 ms while connected; keep 120; graph the last 40 over 30–66 fps, widened to fit readings outside it (6 fps margin, 36 fps span at least), line 1.6px accent; value "—" with no data. Target 60; dip chance .005/sample lasting 6–19 samples at 36–48 fps; smoothing ×.6. The reading renders at 14px, not `.gauge b`'s size: `#device b` outranks `.gauge b` in the mockup cascade, and the app keeps that |
| Settings button | Toggles Settings; `aria-expanded` true = white |
| Scroll | `condensed` when scrollY > 24 (min-height 64px, tagline + status hidden). Moving ≥6px down past 24 adds `:root.hd-hidden` (header clipped away); any ≥6px up reveals. Focus inside the header reveals it |

## Face page

### Preview

| Item | Value |
| --- | --- |
| Canvas | Redraws every animation frame unless effect is Gradient, reduced motion, or Dual effect with speed 0. Draws into `#settings-face` instead when Display settings is visible |
| Dot grid | `pitch = min(w/108, max(1.5, (h-78)/52))`; cols/rows rounded up to even; lit if mask alpha ≥105; lit radius .393·pitch, unlit .18·pitch in `#ffffff1a` |
| Layout | Mask scale (1.7, 1.45), translate (−25, −17); eye +2 y; nose at (+42, −8) after mouth offset +19, nose path in 1/64 units; by face size %, the eye scales about its centre (heart and googly keep their size), the mouth about the seam at (50, 7) and the nose about the seam at (8, 2.5), in firmware mouth-canvas units, as `placeOnHead` does |
| Brightness | Lit alpha = √(displayBrightness/100) |
| Colour | Mix 0..1 rounded to 1/24 between `led` and second colour. Spiral/Plasma/Radial use second = avg(led, accent rotated). Phase = t/1200 (Dual: × speed/50, negative for Reverse) |
| Effects | Gradient: y/(rows−1) · Spiral: (1+sin(angle+r·21−φ))/2 · Plasma: .5+.24(sin(dx·28+φ)+sin(dy·31−φ)) · Radial: (1+sin(r·33−φ))/2 · Dual spiral: sin(2·angle+r·25−φ) > 1−2·thickness/100 · Dual circle: sin(r·36−φ) > 1−2·thickness/100 |
| Selection feedback | Choosing a tile fades the face from .48 to 1 over 160 ms |
| Caption | "Face preview" / "Slot machine"; Slots button (toggle) |
| Readout | Eye name · mouth name ("Lip sync" when lip sync is on) |
| Spin | 10 rolls every 65 ms (1 roll with reduced motion), random 000–999, then `aria-label` "Spin again. Result NNN". Slots text: bold 36px monospace |
| Reactions on face | glitch: state for 950, face shakes ±(glitchStrength × .1)px, 260 ms × 3, opacity .6 · blink: eye squashed to 12% at 0–160 and 320–480 · hearts: eye becomes Heart for 1500. A reaction turns Slots off |

### Quick settings tiles

Default order and visibility: Lip sync, Fan, Glitch, Head visible; Boop, Gestures, Blink, Hearts, Brightness hidden.

| Tile | Value text | Tap |
| --- | --- | --- |
| Lip sync | Off / `NN%` / "—" offline; 7-column dot meter every 140 ms (level 20–80 random) | Opens Settings › Lip sync (no extra history step) |
| Fan | `NN%` / Off; spinner period 3.2 − fan/40 s, paused when off | Cycle: next Cooling preset (30, 60, 100) above current, else 0 (35 → 60 → 100 → 0 → 30) |
| Glitch | Tap | Reaction, drain bar 950 ms |
| Head | "Level" or `pitch° roll°` (minus sign U+2212); 9×9 dot horizon icon | Recenter (pitch = roll = 0) |
| Boop | On / Off | Toggle motion.boop |
| Gestures | `n/5` | All on if none on, else all off |
| Blink | Tap | Reaction, drain 480 ms |
| Hearts | Tap | Reaction, drain 1500 ms |
| Brightness | `NN%`; glow opacity .2 + brightness/125 | Cycle 25 → 50 → 80 → 100 → 25 |

Edit mode: button text Edit/Done; tiles wiggle (.3 s alternate, ±.6°, even tiles offset −.15 s) with dashed outline and pointer-events off; remove (−) focuses Edit; tray lists hidden tiles under "Settings" and "Reactions" groups, adding appends the tile at the end and focuses the next add or Edit. Empty tray text "Everything is on the panel." A tile hidden because the fan is unavailable is not offered.

### Library

| Item | Value |
| --- | --- |
| Mode toggle | Eye / Mouth sliding pill (drag, tap a side, ←/→). Pill moves .24 s `cubic-bezier(.2,.7,.2,1)` |
| Eyes (14, in order) | Neutral, Googly, Heart, Smile, Angry, Sad, Arrow, Circle, Cry, Doubted, Rounded, Sharp, Giggle, Unimpressed |
| Mouths (10, in order) | Neutral, Wah, Eh, Pout, Drooling, Angry, Lower, Shock, Small, Worry |
| Defaults | Eye Neutral, mouth Neutral, mode Eye |
| Grid | 4 columns (3 at ≤500); Shuffle tile spans 2 (1 at ≤500 for eyes, 2 for mouths); selected tile white with accent dot |
| Shuffle | Random entry other than the current one |
| Lip sync row | Only in Mouth mode; switch; hint "Your voice moves the mouth" / "Pick a mouth below" |
| Shuffle dots tilt | `deviceorientation`: x = gamma·.3, y = (beta−60)·.3, clamped ±9px (not with reduced motion) |

BLE "Eye state" / "Mouth state" report the index in these lists.

Sliding toggle rules (Eye/Mouth, Direction, lighting zone, Response, Fan preset): a drag starts after 6px; release ≥24px moves at least one side (nearest side for longer drags); a tap without movement picks the side under the pointer; pointercancel does nothing. Fan preset drags start from the preset nearest the current speed.

## Settings

Open: hide `main`, push history `{kmmx:1}`, dissolve in, scroll to top, focus the title (phone) or category title (desktop). Close: dissolve `main` in, restore face scroll position, focus Settings button. History levels: 0 face, 1 settings, 2 category opened from the phone list; a reload with a level resets to face. Back button label: "Back to Settings" (phone detail) or "Back to Face". Switching across 760px keeps a detail view.

| Category (order) | Subtitle | Phone tile value |
| --- | --- | --- |
| Display & colors | Brightness, LEDs and effects | Face brightness % |
| Lip sync | Microphone readings and mouth tuning | On / Off |
| Motion & gestures | Orientation, detection and glitch | gestures on `/5` |
| Cooling fan | Presets and speed | `NN%` / Off (hidden without fan) |
| Device information | Hardware and connection | none (full-width row) |

Every card with a reset button restores the listed keys to defaults (reset is a write).

### Controls

| id | Label | Min | Max | Step | Default | Unit | Curve mid |
| --- | --- | --- | --- | --- | --- | --- | --- |
| displayBrightness | Face brightness | 0 | 100 | 1 | 80 | % | 25 |
| horn | Horn brightness | 0 | 100 | 1 | 15 | % | 25 |
| cheek | Cheek brightness | 0 | 100 | 1 | 15 | % | 25 |
| faceEye | Eyes | 50 | 200 | 5 | 100 | % | (linear) |
| faceMouth | Mouth | 50 | 200 | 5 | 100 | % | (linear) |
| faceNose | Nose | 50 | 200 | 5 | 100 | % | (linear) |
| thickness | Thickness | 1 | 100 | 1 | 50 | % | (linear) |
| speed | Speed | 0 | 100 | 1 | 50 | % | (linear) |
| gate | Noise gate | 0 | 10000 | 1 | 700 | (none) | 500 |
| size | Mouth size | 0.25 | 4 | 0.05 | 1 | × | 1 |
| AH / EE / OH / OO / TH | (aria) `<name> sensitivity` | 0 | 5 | 0.01 | 3.5 / 1.3 / 1.5 / 1.1 / 1 | × | 1 |
| tapSensitivity | Tap sensitivity | 0 | 100 | 1 | 50 | % | (linear) |
| glitchIntensity | Automatic glitch intensity | 0 | 100 | 1 | 50 | % | (linear) |
| glitchStrength | Manual effect strength | 0 | 100 | 1 | 50 | % | (linear) |
| fan | Fan speed | 0 | 100 | 1 | 35 | % | (linear) |

Output text: `×` values with 2 decimals, others the value plus unit. Curved sliders (a Curve mid): the value at track position t (0–1) is min + (max−min)·(rᵗ−1)/(r−1) with r = ((max−mid)/(mid−min))², so mid sits at the middle and small values get more of the track (Mouth size: an exact log scale). The input runs over 1000 track positions and reports the value through aria-valuenow/aria-valuetext; arrows step the value by Step, Page Up/Down move a tenth of the track, Home/End go to min/max. Linear sliders: t = (v−min)/(max−min). Slider fill `--lit` = 100·t %.

| id | Kind | Values | Default |
| --- | --- | --- | --- |
| effect | Option grid | Gradient, Spiral, Plasma, Radial, Dual spiral, Dual circle | Gradient |
| direction | 2-way pill | Forward, Reverse | Forward |
| response | 3-way pill | Snappy, Natural, Smooth | Natural |
| fan-presets | 3-way pill | Quiet 30, Balanced 60, Max 100 | (35 = none pressed) |
| brightness zone | 3-way pill, UI only | Face, Horn, Cheek (each shows its %) | Face |
| led / led2 | Colour | | `#ff446c` / `#ff446c` |
| cheekColor / sparkle | Colour | | `#ff446c` / `#f9826c` |
| lipEnabled | Switch | | on |
| tap, petting, tilt, upsideDown, boop | Option toggles | | all on |

### Display & colors

- Preview panel: settings face canvas, readout `Eye · Mouth`, zone picker; only the chosen zone's slider shows.
- Face size card hidden without face-size support.
- Palettes: Sunset (`#ffa393`, `#ff2b5b`, `#ff446c`, `#f9826c`), Ice blue (`#c0f4ff`, `#4276ff`, `#315bdc`, `#69edff`), Acid lime (`#f4ffad`, `#9ad900`, `#60b93e`, `#e5ff58`), Graphite (`#f5f5f5`, `#8d8d98`, `#686870`, `#e3e3eb`) for led, led2, cheekColor, sparkle. Pressed when all four match. Applying one switches Spiral/Plasma/Radial to Gradient.
- New palette saves the current four colours; limit 8 ("New palette, limit of 8 reached" disabled). Status: "This palette is already saved." / "Added custom N." / "Custom N removed."; named "Custom N"; remove focuses New palette. Custom palettes are persisted in the app (M4), not in the mockup.
- Colour rules: changing `led` while Gradient and led = led2 also sets led2; changing led or led2 under Spiral/Plasma/Radial switches to Gradient. Swatch hex shown uppercase.
- Thickness, Speed and Direction show only for Dual effects.

### Lip sync

- Status card: lip sync switch; status text (first match): last write here failed "Couldn't save the last lip sync change. Try again." · off "Lip sync is off. Manual mouth controls are enabled." · disconnected "Controller disconnected. Waiting for microphone status." · "Sample level is below the noise gate." / "Sample level is at or above the noise gate."
- With lip sync off, the other cards are greyed (`.off`) and inert.
- Microphone card (sample only when connected, else "Unavailable"): 64 samples, `level(t) = round(230 + 130·sin²(7t) + 8100·max(0, sin 2.4t)²·(.25 + .75·cos²(10t)))` at t = i·.08, last sample fixed at 1840. Play/Pause sample advances every 80 ms (only when visible, connected, lip sync on). Gauge 0–10000 with gate marker; drag on the gauge (x) or history (y) sets the gate. History: 64 bars, y = 110 − 88·v/10000, open bars white. Min/Average/Max stats.
- Mouth shapes: scores = round(base × scale) capped at 100 with base AH 22, EE 21, OH 16, OO 12, TH 7; all 0 when gate > level. Bar width = min(100, 2·score)%; rank 1 opacity .95 and accent row, rank 2 .65, others .3. History strip shows the top three at left 0/40/66%, width 38/24/34%. Edit (pencil ↔ check) reveals the sensitivity sliders. Error "Couldn't save the sensitivity. Try again." when the failed write came from these.
- Tuning: Mouth size, Response.

### Motion & gestures

- Head orientation: sample pitch 12°, roll −8°; framed-horizon SVG (width ≥360, height 180); Recenter zeros both.
- Gesture detection: five toggles + Tap sensitivity ("Lower values respond to lighter taps.").
- Glitch: Trigger shows "Glitch preview · N%", inset glow N/3 px, shakes ±N·.1 px 260 ms × 2, returns to "Ready" after 950. Ended when leaving the category or Settings, or when the tab hides.

### Cooling fan

Power switch toggles 0 ↔ last non-zero speed. Big readout `NN%`/Off; label "<Preset|Custom> · running" or "Fan stopped". Presets and Fine-tune (`<details>`, Fan speed slider) inert while off.

### Device information

- Stats: Device name `KMMX V4`, Connection (status text).
- Device ID `kQ3x9FpZ7LmA2bWc1dE4gH==`: "—" until paired; last 6 chars uppercase, tap toggles full ("Tap to show the full ID" / "Tap to shorten"; before pairing "Connect once to read it").
- Firmware commit `a1b2c3d4e5f6-dirty` while connected, else "—". Easter egg: 7 taps; from tap 3 shows "N taps to go" with dot progress; at 7 "Signed by the maker" and the maker note.
- Bluetooth details (`<details>`, +/−): every readable characteristic the suit has, as it last sent it (`src/device/raw.ts`): name (with the field order for records, e.g. "Face sizes (eye, mouth, nose)"), UUID (`· notify` for streamed ones), the value's meaning in the firmware's units, and the bytes in hex as sent. Values are short: a number as sent (brightness 0–100, effect options 0–255), a name for an enum (`On`, `Spiral`, `Inverted`; an unknown index shows the number), `#RRGGBB`, fields joined with ` · ` (scores and scale factors in AH EE OH OO TH order, FPS `measured / target`, orientation `pitch° roll°` or `Unavailable` / `Unsupported`). Viseme status shows gate, shape, opening/60 and RMS, then only what needs attention (`Applying`, mic errors, `Invalid`, `Audio error`). A value the panel wrote and hasn't read back says "sent, not read back". Bytes that don't fit the layout show "Unexpected N bytes"; an unknown record version shows "Unknown version N". The list updates every 500 ms while open; offline it says "Connect to read the suit." Write-only commands (Reboot, Glitch trigger, Spin, Recenter) are not listed. Real V4 suit on firmware 3.0: 17 rows (Face state, Lighting and Display effect carry the face, brightness and effect); demo: 15 (no viseme status or scores). Refresh (disabled offline) reads every setting again → "Values refreshed at <locale time>".

## Demo controls (`#info` › Simulate)

| Button | Effect |
| --- | --- |
| Lose connection | Disabled offline. See Transitions |
| Fail next change | Toggle; the next write fails once, then it un-presses |
| Offer an update | Shows `#app-update`, closes `#info`. Independent of real PWA updates |
| Fan fitted (on) | Off: hides Fan tile (remembers its visibility), Cooling category and Fan BLE row; active Cooling falls back to Display |
| Face size support (on) | Off: hides Face size card and Face sizes BLE row; face draws at 100% |
| Use my motion sensor (on where available) | Toggle. Tried automatically on every pair and reconnect tap (so iOS can ask), silently: without a sensor the sample angles stay and the toggle shows off. Turning it off keeps it off for the session. On: head orientation comes from this device's `deviceorientation` (phone held upright, screen towards you, back camera = gaze), every 50 ms, zeroed where it was turned on and at each Recenter. Asks for permission where the browser does (iOS). No reading within 1.5 s or denied after pressing it: notice with the reason, stays off |
| Use my microphone (off) | Toggle. On: the Lip sync page's readings and the Lip sync tile's meter come from this device's microphone (RMS in 16-bit sample units, capped at 10000; meter % = RMS / 80) and the readings start playing. Denied or missing: notice with the reason, stays off. Off: the sample run returns, paused |

## Animations

| Name | Spec |
| --- | --- |
| Dot dissolve | Mask of 14px dot grid; 4 random steps over 12×12 cells (radius 5px, 10px at end). Default 150 ms; reverse runs at .75×. Used for Settings, categories, `main`, dialogs (120), splash exit (300) |
| Dialog open / close | `showModal` + dissolve 120 + backdrop fade 120 / backdrop fade 90 + reverse dissolve 120, then close. Escape, outside click and forms all use it |
| `pulse` | Logo dot opacity .3 at 50%, 1.6 s infinite (.5 s when busy) |
| `boot-power` | 560 ms linear: 0% opacity 0 brightness 2.4 · 8% .9 · 16% .1 · 28% 1 · 36% .35 · 100% 1 |
| `splash-blink` | Current step bar, 1 s steps(2), opacity .35 |
| `drain` | Reaction dotted bar scales 1 → 0 over the reaction length, linear |
| `wiggle` | ±.6° .3 s ease-in-out alternate |
| `turn` | Fan spinner 1 turn per `--dur` |
| `maker-in` | .2 s ease-out from opacity 0, scale .96 |
| Transitions | Buttons .18 s (active scale .97, .15 s); hover brightness 1.24 (pressed .92); switch .2 s; settings switch .3 s `cubic-bezier(.4,0,.2,1)`; header and sticky tops .2 s |
| Splash LED field | Pitch clamp(round(min(w,h)/70), 5, 12); unlit dots pink at .06; logo centre/size: phone (.5, .4, .34), desktop ≥900 (x centred in the right column, .46, .5). Idle breath, search scan sweep, connect/load fill line with easing towards the next step (τ 1.6 s, 85%), done pulse. Tap while pairing jolts the dots for 300 ms. Handoff: each logo dot flies to the nearest header-mark dot of its colour (700 ms, eased, staggered by hash) |
| Reduced motion | All CSS transitions and animations off; dissolves skipped; splash draws one still frame; spin rolls once; no tilt, no glitch shake |

## Breakpoints

| Query | Changes |
| --- | --- |
| max 360 | Tighter device pill, gauge canvas 22px; connection panel padding 16 |
| max 420 | Tagline 9px; settings option wrap |
| max 500 | Radius 23; body inline padding 14; library 3 columns; smaller tiles, header buttons 46px; device name hidden; fine-tune and palettes 1/2 columns |
| min 560 | Splash buttons side by side |
| max 760 / min 761 | Settings list/detail split vs. side-nav layout; app imprint footer on desktop; offline note spacing |
| max 820 | Single column, `.wrap` max 610px, header 76px, preview row clamp(215px, 55vw, 310px), bottom padding 35svh |
| max 820 and min-height 570 | Sticky preview (`--stage` clamp(185px, min(57vw, 30svh), 310px)) and sticky library heading |
| max 899 / min 900 | Splash: log at top (phone) vs. log + step checklist on the left (desktop, 10 lines) |
| max 1020 | Gap 10; columns 40/60; tile height 103px |
| hover:hover | Hover brightness and option hover colours |
| pointer:coarse | Small buttons get ~44px tap areas |
| prefers-reduced-motion | See Animations |

Desktop (>1020): `main` columns 41fr/56fr, gap clamp(28px, 4vw, 60px), `.wrap` max 1140px.

## Assets

| Asset | Source | Use |
| --- | --- | --- |
| Doto (variable 100–900) | `mockups/fonts/doto/doto.ttf` + `OFL.txt` | Headings, wordmark sizing |
| Space Grotesk (300–700) | `mockups/fonts/spacegrotesk/spacegrotesk.ttf` + `OFL.txt` | Body |
| Space Mono (400) | `mockups/fonts/spacemono/spacemono.ttf` + `OFL.txt` | Values, labels |
| Favicon | `favicon.png`, `favicon-hidden.png` (repo root) | Swapped while the tab is hidden |
| Maker GIF | `asset/Kimmix50x50.gif` | Maker note, 96px, pixelated |
| Dot icons | Inline 9×9 bitmaps (l.942), dots r .42 | 42 symbols: gear, eye, mouth, close, sun, audio, slots, back, next, shuffle, motion, fan, glitch, heart, blink, boop, plus, edit, check, reset, bolt, mic, wave, smooth, horn, cheek, thick, speed, sense, gradient, spiral, plasma, radial, dualspiral, dualcircle, hand, palm, cube, upside, minus, device, nose |
| Wordmark | Inline K/M/X bitmaps (l.1021), dot r .424, accent dot (43, 7.5) r 1.5 | Header and splash |
| Mark | 11×9 bitmap of `asset/svg/control-icon.svg` (l.1046) | Header; splash landing target |
| Signal bars | 4 dot columns (l.1009) | Device button |
| Face art | Eye/mouth vector paths with view boxes (l.1050); nose Path2D (l.1127) | Preview and tiles |
| Splash logo | Two stroked paths (l.2240) | LED field |

Other fonts in `mockups/fonts` (Chakra Petch, IBM Plex Mono, Orbitron, Oxanium, Rajdhani) are not used by this mockup.
