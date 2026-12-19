# KMMX Control Panel redesign

Our goal is to prototype a Nothing OS–inspired redesign of the [current KMMX Control Panel](../index.html). Use these mockups to decide how the app should look and feel before changing the production interface.

## Start here

Open [the design library](index.html) in a browser. The [main mockup](nothing-mockup.html) combines selected ideas into one navigable concept. The other pages let us compare layouts, controls and previews in isolation.

The [Nothing OS 02](nothing-os-02.html) study adds a segmented face brightness slider, compact Quick Settings and explicit reaction feedback. Fan cycles through speed presets and Off, matching the main mockup.

The [Dashboard variants study](nothing-dashboard-variants.html) compares a balanced layout, a preview-first layout, and a controls-first layout. Lighting, fan speed, and pitch and roll samples carry across all three as you switch.

The [Settings footer ideas](settings-footer-ideas.html) study compares Centered, App card, and Bottom imprint on both the mobile category overview and the desktop split view with Cooling fan open. On desktop, the App card sits below the sidebar while Bottom imprint spans both columns.

The [Display & colors study](display-colors-ideas.html) uses a simulated LED preview to explore brightness and color controls for the face display, horn and cheek panel.

The [Display & colors layouts study](display-layout-ideas.html) compares the current settings page with four other arrangements: zone tiles, tap the helmet, effect gallery and simple first. The controls are shared, so a change made in one concept carries over to the others.

The [Half-face preview study](half-face-preview-ideas.html) compares three side-view treatments of the photographed helmet, with dot-matrix renders for the visor, horn and cheek panel.

The [Boop calibration](boop-calibration-ideas.html) study compares four redesigns of the VL6180X calibration card on a simulated sensor: ruler and zones, guided steps, a side profile of the visor and a live scope. [Revision 2](boop-calibration-ideas-2.html) keeps two of them. One reduces the ruler to a single bar, and the other sets thresholds by dragging lines on the scope. [Revision 3](boop-calibration-ideas-3.html) restyles the scope in the app's own components. The history uses the same dot-matrix columns as the microphone history, its threshold lines drag like the noise gate, and the distances use the white-fill slider bar.

The [Author easter egg study](author-easter-egg-ideas.html) hides a hello from Kimmix on the **Device information** page. It compares three ways to find it: tap **Build** seven times, press and hold the **Made by** row so Kimmix climbs into view, or tap that row to light Kimmix up dot by dot like the visor.

The [Header ideas 02](header-ideas-2.html) study starts from the main mockup header and tests how much live state it should carry: an FPS gauge on the device button, a status rail of labeled readouts and a pinned Fan chip. Reactions such as Glitch stay out of the header. Every concept sticks and condenses to 64px when its preview scrolls. Shared controls set the width, connection and fan for every concept.

The [Instrument pill variants](header-pill-ideas.html) study refines the Instrument pill from Header ideas 02. It compares the original with a split readout tile, a line backdrop across the whole button, LED dot columns, the connection word inside the gauge and a stacked number. Every variant condenses on scroll. Two more previews test scroll behavior above a pinned face preview: a header that always sticks, and one that hides on scroll down and returns on scroll up.

The [Pairing splash 02](splash-ideas.html) study keeps the live full-screen LED field and its animations, and compares four ways to add readable status, six labeled steps, 52px **Connect** and **Continue offline** buttons and a fixed-height boot log. **Sheet** puts them on an opaque bottom sheet, or a side card on desktop. **Dot type** lights the status word and percentage on the field itself. **Console** leads with the boot log, which takes the left side on desktop. **Corners** spreads them along the screen edges. Use the Concept menu to switch concepts and to simulate success, old firmware, a dropped link, failure, a closed device list, Bluetooth off or blocked, and a browser without Bluetooth.

The [Panel boot](boot-ideas.html) study plays on the real main mockup and compares four ways for the panel to load in from top to bottom once pairing is done: **Cascade** fades each block in as it rises a few pixels, **Scan line** sweeps a pink line down and flickers each block on as it passes, **Power on** flickers blocks on like LED panels warming up, and **Unroll** draws each block down from its top edge. Each block waits according to its place on screen, so phone and desktop both read top to bottom. The header mark stays lit so the splash logo still lands on it, the boot starts as the splash fades, and with reduced motion everything simply appears.

## Design direction

A wearer should be able to glance at the panel, see what the helmet is doing and change one thing without losing sight of the result. For example, while adjusting the horn, keep **Horn**, its brightness and the illuminated horn visible together. The rest of the panel should stay quiet enough to judge the LED color.

The [main mockup](nothing-mockup.html) was the starting design for the 2.0 app; the app has since moved past it and is no longer compared against it. The guidelines below describe how to extend it. A study can vary one of these choices when it explains what the comparison will test.

### What to borrow from Nothing OS

| Reference | Design idea | How to use it in KMMX |
| --- | --- | --- |
| [Nothing OS Evolution](https://nothing.community/d/61774) | OS 2.0 paired a monochrome home screen with widgets that act as controls. | Give **Fan** a direct toggle and a speed readout. Leave presets and fine adjustment in [Cooling fan](fan-ideas.html). |
| [OS 3.0 release](https://nothing.community/d/22988) | Customizable lock screens and the Countdown widget put timely information within reach. | Let users choose frequent reactions for Quick Settings. While **Glitch** runs, use that same tile to show how much time remains. |
| [OS 4.0 release](https://nothing.community/d/47265) | Larger 2×2 Quick Settings tiles and several widget sizes allow different levels of detail. | Compare compact R01 and wider R07 in [Quick Settings](quick-settings-ideas-2.html). Give a tile more space if it makes a reading legible or saves a trip to settings. |
| [OS 5.0 design rationale](https://nothing.community/d/61774) | Nothing adopted Geist for everyday text, reserved dot lettering for distinctive moments and introduced frosted layers to show depth. | Keep the KMMX type pairing. Try translucency on a temporary picker only if the underlying page helps users stay oriented. Keep LED previews and their labels on opaque surfaces. |
| [Phone (3) Glyph Matrix](https://us.nothing.tech/products/phone-3) | The rear display shows a camera countdown where the subject can see it. | Put feedback where the user is looking. A change to cheek brightness should be visible on the cheek, even when the slider already shows the new value. |

### Color and hierarchy

Use the main mockup’s CSS variables as the starting point for new studies. These are KMMX values. Keep the interface palette stable across helmet themes so users can compare LED colors.

| Role | Token and value | Use |
| --- | --- | --- |
| Canvas | `--base` `#101014` | Page background and space between groups. |
| Tile and inset | `--tile` `#16161A`, `--card` `#0B0B0E` | Group related controls on a tile. Use the deeper shade for an inset preview or instrument. |
| Primary pair | `--paper` `#FFFFFF`, `--ink` `#0B0B0C` | White text on dark tiles. Invert to dark text on white for a persistent selection. |
| Secondary text | `--soft` `#C6C6C6` | Units, descriptions and secondary labels on dark surfaces. Reserve `--muted` `#606060` for decorative marks on charcoal. |
| Signal | `--accent` `#FF446C` | Focus, a switch, a key reading or a brief reaction fill. Use dark ink on solid pink. |
| Divider | `--line` `#FFFFFF20` | Optional separation inside a group. Use a stronger edge when users need the boundary to identify a control. |

A selected white **Fan** tile can sit alongside a pink **Glitch** tile while a reaction plays. When the effect ends, **Glitch** returns to charcoal and **Fan** stays white. This distinction should still be clear from their labels in grayscale.

### Typography and icons

Follow [font pairing 01](font-ideas.html). Use the local files in [fonts/](fonts/) so studies can be compared offline.

- **Doto Black (900)** gives short display headings their dot pattern. If a heading needs several lines on a phone, shorten it or use Space Grotesk. Keep dense instructions and device names in a continuous stroke.
- **Space Grotesk** carries navigation, control names, status and instructions. Start with the mockup’s 16px body size and 1.35 line height. Use sentence case and specific labels such as **Fan speed**.
- **Space Mono** carries values like `65%` and `−12°`. Keep the sign and unit attached. Reserve room for the widest expected value so a change from `9%` to `100%` leaves the label and control in place.
- Start with the main icon style at 22px with a 1.8px rounded stroke, or 26px in Quick Settings. Use a circle for a single compact action. Give icon-only buttons an accessible name. Save dense dot graphics for recognizable face patterns, reactions and instruments.

### Layout and responsive behavior

Start from the [dashboard](nothing-mockup.html) dimensions below. Use the [dashboard variants](nothing-dashboard-variants.html) to test a different emphasis with the same sample data.

| Area | Baseline | Review question |
| --- | --- | --- |
| Desktop | Center the content up to 1140px with 20px minimum side padding. The main grid uses `41fr 56fr`. | Can you compare the preview with the face library without moving between views? |
| Groups | Use a 14px gap and 28px outer radius for major surfaces. Keep labels closer to their own values than to the next group. | Can you tell which value belongs to each control without tracing a divider? |
| Phone | At 820px and below the dashboard stacks into one column. Keep compact controls in pairs while their text fits. | Can you reach the main action and see its result without horizontal scrolling? |
| Compact phone | Check the 500px breakpoint and a 320px viewport. Let labels wrap or stack controls before shrinking the touch area. | Do long device names, signed angles and three-digit percentages still fit? |

Keep the keyboard sequence consistent with the visual order. In [desktop settings](desktop-settings-ideas.html), place related panels side by side when both are useful during the same adjustment. On a narrow screen, keep the selected zone and its control together.

### Controls and feedback

Choose the interaction from the way the setting behaves. The examples are review criteria for new studies, including states that a static mockup may omit.

| Pattern | Visible behavior | Interaction |
| --- | --- | --- |
| Persistent toggle | **Fan** reads **Off** or a speed such as **35%**. Its surface stays inverted while enabled. | Keep the button name stable and update `aria-pressed` with the state. |
| One-shot reaction | **Glitch** moves from **Tap** to **Playing** and back to **Tap**. A draining dot bar can show progress. | Use a regular button. Keep the running label visible with motion reduced. |
| Continuous value | [Brightness](slider-ideas.html) shows its percentage while the preview updates. | Use a labeled range input with arrow-key adjustment. Keep the number clear of the dragging finger. |
| Single choice | In [Display & colors](display-colors-ideas.html), mark the selected zone by name and a visible selection indicator. | For mutually exclusive options, use a radio group or native select. Preserve each zone’s value when switching. |
| Edit mode | Show add and remove actions only while editing Quick Settings. | Give removal buttons specific names such as **Remove Fan**. After removing a tile, move focus to a nearby control. |

Use the main mockup’s 150ms press and 180ms color transitions as starting points. Respond to input immediately. Let the effect duration drive a countdown. With reduced motion, remove scaling, spinning and pulsing while retaining the value, state and completion feedback.

### Device previews and telemetry

- **Show the affected part.** In the [half-face preview](half-face-preview-ideas.html), keep the visor, horn and cheek in fixed positions. When comparing zones, hold the framing and unrelated LEDs steady. Keep selection marks outside the lit pixels.
- **Keep readings interpretable.** Pair the [framed horizon](orientation-ideas.html) with labeled pitch and roll in degrees. Give the [FPS graph](fps-ideas.html) a readable number. Keep decorative graph lines faint enough that header text remains clear.
- **Distinguish device data from a demo.** Label generated readings **Simulated**. During [loading](loading-preview.html), reserve the space for the result. If the connection drops, show **Disconnected** with an em dash for unavailable readings. A zero implies an actual measurement.
- **Separate preview from confirmation.** A local preview may update while a device change is pending. If the app cannot verify the change, keep that uncertainty visible. Avoid reporting success based on the preview alone.

### Review a study

Run the checks that apply to the study. Use the same input values for every variant and record which version makes the task easier and why.

- [ ] At 320px, 820px and a wide desktop size, set the fan to 35%, trigger Glitch and verify the fan state stays legible throughout.
- [ ] Change only the horn brightness. Check the visor and cheek remain unchanged, then switch zones and return to confirm the value.
- [ ] Tab through the controls, activate buttons with Enter and Space, and adjust sliders with arrow keys. Check focus on charcoal, white and pink.
- [ ] Repeat with reduced motion and with simulated or unavailable data. Verify that a stopped animation or missing measurement cannot be mistaken for a device state.
- [ ] Check the contrast and touch targets below in default, selected and active states.

#### Accessibility targets

- Test text against its actual background in each control state. Aim for at least 4.5:1 for ordinary text and 3:1 for large text. On solid KMMX pink, dark ink gives about 5.9:1 and white gives about 3.3:1. Pair color with a visible label, icon, or shape so users can tell which control is selected or which state needs attention. [WCAG text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [WCAG use of color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)
- Keep keyboard focus visible on dark and light surfaces. Aim for a 44 × 44 CSS pixel hit area on primary touch controls. WCAG 2.2 AA sets a 24 × 24 CSS pixel minimum with exceptions, including sufficient spacing. [WCAG focus visibility](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) · [WCAG minimum target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)

## Decisions so far

The **Bottom imprint** from [Settings footer ideas](settings-footer-ideas.html) appears below the category tiles on the mobile Settings overview. On desktop, Face and every Settings category share a compact one-line footer with the app name, version, build, and credit.

The header uses the **Original** [Instrument pill](header-pill-ideas.html). The FPS line and reading sit in an inset gauge on the device button instead of faintly behind the logo. Without a reading, the gauge shows an em dash. On phones the device name moves to the device dialog and the gauge stays. The header uses [Reveal on scroll up](header-pill-ideas.html): it condenses to 64px, hides while you scroll down and returns when you scroll up or focus one of its buttons. The pinned face preview, the library heading and the settings bar move down to make room while it shows.

The Motion card uses [06 — Framed horizon](orientation-ideas.html). It shows pitch and roll only because the firmware does not provide yaw. The mockup uses [pairing 01](font-ideas.html) with Doto Black for headings, Space Grotesk for body text and Space Mono for numeric readouts.

The pairing splash uses **03 Console** from [Pairing splash 02](splash-ideas.html). The LED field fills the screen, as in the live app. On phones, status, six labeled steps, **Connect** and **Continue offline** sit low. The boot log runs down from the top, as in 04 Corners, and keeps every line of the run. On desktop they take the left half, with the steps as an ok checklist, and the logo moves right. The splash has no header of its own. On connect, the logo's dots fly into the header's dot mark and round off into its dots, as the live handoff does, before the field fades to reveal the panel. With reduced motion the splash simply closes. The main mockup plays only the success path; the study keeps the failure states.

The panel boots with **03 Power on** from [Panel boot](boot-ideas.html). The panel stays hidden under the splash, apart from the header mark the logo lands on. As the splash fades, each block flickers on like an LED panel warming up, waiting by its place on screen so the panel lights from the top down within 0.8s. **Continue offline** boots the same way, and with reduced motion the panel simply appears.

The **Device information** page hides the [Seven taps easter egg](author-easter-egg-ideas.html). Tapping **Firmware commit** seven times opens a maker's note from Kimmix. From the third tap, a counter shows how many taps are left.

## Adding a study

For every new mockup page, add a link in the relevant section of [index.html](index.html). Use the study’s title as the link label, and add a short description and link to this README. Keep HTML studies in this folder and use relative paths such as `../asset/` for shared app resources. Once a concept is chosen, apply it to the main mockup and record the decision here.

Move the **New** badge to the most recently added mockup link. Remove it from the previous link so the index shows exactly one **New** badge.
