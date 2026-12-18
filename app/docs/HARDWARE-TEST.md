# Hardware test: the panel with a real KMMX suit

The panel talks to a real controller over Web Bluetooth by default. Automated tests use a fake Bluetooth stack (`tests/hardware.spec.ts`, `src/device/bluetooth.test.ts`), so these steps are the first run against real hardware. Write the result next to each step (OK, or what happened) and send back the notes plus the console lines described in [What to send back](#what-to-send-back).

Wiring and protocol notes: [HANDOFF.md › Live hardware](HANDOFF.md#14-live-hardware-web-bluetooth).

## Before you start

- **Browser:** desktop Chrome or Edge (Windows, macOS, ChromeOS, Linux with BlueZ), or Chrome on Android. Firefox and Safari have no Web Bluetooth; the panel opens in demo mode there.
- **Secure address:** Web Bluetooth only works on `https://` or on `localhost`. The LAN address of the dev server (`http://<PC-IP>:5183`) is **not** secure, so a phone that opens it gets demo mode. Use USB port forwarding for the phone (section C).
- **Bluetooth on** in Windows (Settings › Bluetooth & devices) and the suit powered on, close by. Do **not** pair the suit in Windows Settings; the browser connects to it directly.
- **Close the root controller** (`index.html` at the repository root) in other tabs: a suit accepts one connection at a time.
- **Debug log:** add `?debug=ble` to the address (or run `localStorage.setItem('kmmx-panel:debug', 'ble')` once in the console; `localStorage.removeItem('kmmx-panel:debug')` turns it off). Lines start with `[kmmx-ble]`. Open the console with `F12` › Console and type `kmmx-ble` in its filter box.

## A. Desktop Chrome or Edge

1. Start the app (either one):

   ```powershell
   cd D:\Document\KMMX-ControlPanel\app
   npm run dev          # http://localhost:5183/?debug=ble
   ```

   or the production build with its service worker:

   ```powershell
   cd D:\Document\KMMX-ControlPanel\app
   npm run build
   npm run preview      # http://localhost:4183/?debug=ble
   ```

2. Open the address with `?debug=ble`, then `F12` › Console. The splash shows **Tap to pair** and, under the buttons, **No suit nearby? Try the demo**. No "This browser can't use Bluetooth" message should appear.

### Pair and read settings

3. Tap **Connect**. The browser's device list opens at once. Expected: the suit appears as `KMMX-Fursuit`. Choose it and **Pair**.
4. The splash steps through Find, Link, Load, Sync, Read, Ready. The boot log shows `device: KMMX-Fursuit` and `read  NN characteristics` (31 with firmware 2.3, which adds the Spin and Recenter commands; a V2 board has no fan and no face sizes, so 29). Note the number. The header then shows **KMMX V4 · Connected** (or **KMMX V2**).
   - If a notice says the firmware is missing features, note the number and copy the `characteristics found … missing …` console line.
5. Check that the panel shows the suit's current state, not the demo defaults: the selected eye and mouth in the library match the face, the Fan tile shows the real fan speed (V4), Settings › Display & colors shows the suit's brightness, colours and effect, and Settings › Lip sync shows its noise gate, mouth size, response and the five sensitivities. Copy the console line that starts with `settings {` .
6. Settings › Device information: **Firmware commit** shows 12 hex digits (or `Unavailable` on older firmware). Open **Bluetooth details**; values match what you see on the suit.

### Each control area

For each step: the suit reacts, the header briefly shows **Updating…** then **Connected**, and the console shows a `write <name> <bytes>` line.

7. **Library:** choose three eyes (including Heart and Googly), switch to Mouth, turn **Lip sync** off in the Mouth row, choose three mouths, press **Shuffle**. Turn Lip sync back on.
8. **Quick tiles:** Fan (cycles the Cooling presets 30 → 60 → 100 → 0, V4 only), Glitch (the suit glitches), Boop and Gestures (Edit › add them if hidden), Brightness (25 → 50 → 80 → 100). Note: **Blink** and **Hearts** only animate the preview; the firmware has no command for them (no write is sent, the console says `preview only`). **Spin** (Slot machine on) spins the suit's reels, and **Recenter** (Head tile or Motion & gestures) makes the current head pose read 0° / 0° on the suit; the panel shows what the suit reports next.
9. **Slot machine:** press Slots on the face preview; the suit enters game mode (`write slotMachineEnable 01`). A boop on the suit spins. Press Slots again to leave.
10. **Display & colors:** Face, Horn and Cheek brightness (zone picker), each colour, each palette, every effect (Gradient … Dual circle), Thickness, Speed and Direction for the Dual effects, and Face size (eyes, mouth, nose; V4 vector-face firmware only). Each card's reset button.
11. **Motion & gestures:** the head orientation follows the suit when you tilt it (pitch and roll to 0.1°); **Recenter** makes the current pose level on the suit; the readings that follow start from 0° / 0°. Toggle each gesture, move Tap sensitivity, Automatic glitch intensity, then **Trigger glitch** with two different Manual effect strengths.
12. **Cooling fan (V4):** the power switch, Quiet / Balanced / Max, the Fine-tune slider.
13. **Device information:** **Refresh values** (values are read again; change something on the suit first if you can, e.g. with the root controller, then refresh). **Restart** › Restart: the suit reboots, the header shows **Restarting…**, then **Connecting…**, then **Connected** within about 15 s. Afterwards the lip sync tuning shows the firmware defaults (the firmware resets it on reboot).

### Lip sync with the suit's microphone

The panel never uses your computer's or phone's microphone. Lip sync listens through the suit's own microphone; the panel shows what the controller reports.

14. On the face page, with lip sync on, speak near the suit. The Lip sync tile's dot meter and percentage move with the mouth opening.
15. Open Settings › Lip sync. The Microphone level card says **Live readings from the suit's microphone**; Level, the gauge and the history move while you talk, and the white history dots mark readings at or above the noise gate. **Pause readings** freezes them; **Resume readings** continues.
16. Mouth shapes: the five bars follow your vowels (say "ah", "ee", "oh", "oo", "th"); the strongest is highlighted.
17. Drag the noise gate marker up until talking no longer opens the mouth, then back down. Each release writes once (`write visemeSettings 02 …`). Change Mouth size and Response; edit a sensitivity (pencil). None of these should report **Update failed**. If one does, copy the `write failed:` line.
18. Status text: with the suit's microphone working it reads "Sample level is at or above / below the noise gate." If it says the suit's microphone didn't start or isn't responding, note it (that comes from the controller's status).

### Disconnect and reconnect

19. Device button › **Disconnect**. Header: **Disconnected**; the suit's face keeps its last state. **Reconnect**: connects again **without** the device list; values are read again.
20. Switch the suit off (or walk out of range) while connected. Within a few seconds **Device disconnected** opens. Switch the suit on, wait ~5 s, press **Reconnect**: it connects without the device list.
21. With the suit still off, press Reconnect: after the browser gives up (this can take up to about 30 s, the header shows **Connecting…** meanwhile) a notice "Couldn't connect: …" appears and the panel stays disconnected. Press Reconnect again: this time the device list opens (the panel stops retrying a suit it couldn't reach). Cancel it.
22. Reload the page (`F5`). The splash shows again. Choose **Continue offline**, open the device button and press **Reconnect**: Chrome reconnects to the remembered suit without the device list (console: `getDevices KMMX-Fursuit …`). If the device list opens instead, note your Chrome/Edge version (getDevices may be unavailable).

### V2 and V4

23. With a **V4** board: header **KMMX V4**, Fan tile and Cooling fan category present, Face size card present (vector-face firmware), head orientation moves.
24. With a **V2** board (if you have one): header **KMMX V2**, no Fan tile, no Cooling fan category, no Face size card, and Motion & gestures says "Head movement readings are unavailable." (V2 reports orientation as unsupported). No "firmware is missing features" notice should appear for a V2 board with current firmware.

### An automatic update during a live connection

25. Use the production build (`npm run build; npm run preview`), open http://localhost:4183/?debug=ble and connect to the suit.
26. In a second PowerShell: stop the preview (`Ctrl+C` in its window), then

    ```powershell
    $env:KMMX_BUILD = "hw-update-B"; npm run build; Remove-Item Env:KMMX_BUILD
    npm run preview
    ```

27. Click into the panel window. Within a few seconds it reloads by itself (no prompt), back at the pairing splash; the Bluetooth link is dropped by the reload (expected, see KMMX-PWA-PLAN.md). Check `document.documentElement.dataset.build` prints `hw-update-B`.
28. Reconnect: either **Connect** (the device list opens with the suit listed; choose it) or **Continue offline** › device button › **Reconnect** (no device list). Both must end at **Connected** with the suit's values. Saved palettes and tile layout are still there.

## B. Demo mode still works

29. On the splash press **No suit nearby? Try the demo** (the address gains `?demo`). Connect runs the simulated pairing; the device dialog shows **Simulate**. No Bluetooth chooser opens.

## C. Android Chrome over USB (port forwarding)

30. On the phone: Settings › About phone › tap Build number 7 times; Developer options › **USB debugging** on; also turn on **Bluetooth** and **Location** (Android needs Location for Bluetooth scanning). Connect by USB and allow debugging.
31. On the PC: `npm run build`, then `npm run preview` (leave it running).
32. Desktop Chrome: `chrome://inspect/#devices` › tick **Discover USB devices** › **Port forwarding…** › add `4183` → `localhost:4183` › tick **Enable port forwarding** › Done.
33. On the phone in Chrome open `http://localhost:4183/?debug=ble`. To read the console, click **inspect** under the phone's tab in `chrome://inspect`.
34. Repeat steps 3–22 on the phone (pair, read, each control area, lip sync, disconnect/reconnect). Allow the "Nearby devices" or location permission if Chrome asks.
35. Optional: install (⋮ › Add to Home screen), open it from the home screen and pair again. Remove port forwarding afterwards if you like.

## What to send back

For each section: OK, or what happened. Also:

- Board (V2 / V4), firmware commit (Device information), browser and version (`chrome://version`), OS; for Android the phone model and Android version.
- From the console (filter `kmmx-ble`), copy:
  - the `requestDevice`, `device …` and `characteristics found … missing …` lines from pairing;
  - the `settings {…}` line;
  - every line containing `failed`, `ignored`, `unavailable` or `rejected`;
  - the `gattserverdisconnected` lines from section "Disconnect and reconnect";
  - one `notify visemeStatus …` and one `notify orientation …` line while talking / tilting.
- Any red console errors (copy the full text), and a screenshot of anything that looks wrong.

Notifications are logged at most once a second per characteristic, so the log stays readable. Turn the log off again with `localStorage.removeItem('kmmx-panel:debug')` if you enabled it that way.
