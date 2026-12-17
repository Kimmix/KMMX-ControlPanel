# To do

## Mockup features with no firmware support yet

[The main mockup](mockups/nothing-mockup.html) has these features, but the live app has nothing like them. Each needs firmware work, or a decision to drop it, before the mockup becomes the app.

- [ ] **Blink and Hearts reactions.** BLE has no command for either. Only Glitch has one (`glitchTrigger`). Add the commands to the firmware, or keep only Glitch in the Quick Settings tray.
- [ ] **Slot machine Spin button and reel numbers.** The firmware only turns the game on and off (`slotMachineEnable`) and runs it on the suit. Drop the panel's Spin and reels, or add a spin command.
- [ ] **Recenter, on the Head tile and the Motion page.** [BLE_INTERFACE.md](BLE_INTERFACE.md) says there is no recenter command. Add one to the firmware, or remove the button and make the Head tile a plain readout.
- [ ] **Custom palettes.** These last only for the visit. Save them in `localStorage`, or on the suit if they should follow the helmet.
- [ ] **Quick Settings layout.** Tiles added or removed in Edit mode are lost on reload. Save the layout in `localStorage`.
- [ ] **Fan steps don't agree.** The presets are 30 / 60 / 100 (Quiet, Balanced, Max), but the Fan quick tile steps 0 → 70 → 100. Choose one set of values.

## When you apply the mockup

- [ ] Remove the **Simulate** panel in the device dialog. It only exists to show states a simulated device never reaches, such as a lost connection, a failed write, an update, or firmware without a fan or face sizes.
- [ ] **Face size preview.** Each part grows about its own centre in the mockup. Check where the firmware anchors each part and match it.
- [ ] **Header tilt effect.** In the live app the header's dot array follows the phone's tilt. The mockup header has no dot array, so the Shuffle tile's dots move instead. Decide where this effect belongs, if anywhere.
