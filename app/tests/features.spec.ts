import { expect, test, type Locator, type Page } from '@playwright/test';
import { permissionCalls, preparePage } from './support/page-setup';

// Milestone 3: one flow per feature area (dashboard quick controls and Edit, Settings navigation and
// history, the five Settings categories, dialogs and demo controls), plus keyboard, sticky and touch checks.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const device = (page: Page) => page.getByRole('button', { name: /^KMMX V4 · / });
const settingsButton = (page: Page) => page.locator('header').getByRole('button', { name: 'Settings', exact: true });
const tiles = (page: Page) => page.getByRole('group', { name: 'Quick settings' });
const category = (page: Page, id: string) => page.locator(`[data-category="${id}"]`);
const panel = (page: Page, id: string) => page.locator('#page-' + id);
const historyLevel = (page: Page) => page.evaluate(() => (history.state as { kmmx?: number } | null)?.kmmx ?? 0);

async function connect(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator('[data-splash]')).toHaveCount(0, { timeout: 12_000 });
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
}
async function offline(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue offline' }).click();
  await expect(page.locator('[data-splash]')).toHaveCount(0);
}
async function idle(page: Page): Promise<void> {
  await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected');
}
async function openSimulate(page: Page): Promise<Locator> {
  await device(page).click();
  const dialog = page.getByRole('dialog', { name: 'KMMX V4' });
  await expect(dialog).toBeVisible();
  await dialog.getByText('Simulate', { exact: true }).click();
  return dialog;
}
async function closeDialog(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

let errors: string[];
test.beforeEach(async ({ page, context }) => {
  await context.clearPermissions();
  errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await preparePage(page);
});
test.afterEach(async ({ page }) => {
  // Tests that open their own context never load the default page.
  if (page.url() !== 'about:blank') expect(await permissionCalls(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test.describe('dashboard', () => {
  test.use({ viewport: PHONE });

  test('quick tiles change the device and Edit reorders what shows', async ({ page }) => {
    await page.goto('/?demo');
    await connect(page);
    const fan = tiles(page).getByRole('button', { name: /% Fan$|^Off Fan$/ });
    await expect(fan).toHaveAccessibleName('35% Fan');
    await fan.click();
    await expect(device(page)).toHaveAccessibleName('KMMX V4 · Updating settings…');
    await expect(fan).toHaveAccessibleName('60% Fan');
    await idle(page);

    await tiles(page).getByRole('button', { name: /^Tap Glitch$/ }).click();
    await expect(page.locator('[data-name="Glitch"] button').first()).toHaveClass(/firing/);
    await idle(page);

    // Edit: remove Glitch, focus returns to Edit; add Boop from the tray, it appears at the end.
    const edit = page.getByRole('button', { name: 'Edit', exact: true });
    await edit.click();
    await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove Glitch' }).click();
    await expect(page.locator('[data-name="Glitch"]')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Done' })).toBeFocused();
    const tray = page.getByRole('group', { name: 'Add to quick settings' });
    await tray.getByRole('button', { name: 'Boop' }).click();
    await expect(page.locator('[data-name="Boop"]')).toBeVisible();
    await expect(tray.getByRole('button', { name: 'Glitch' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(tray).toBeHidden();
    const shown = await page.locator('[aria-labelledby=quickTitle] > div:not([hidden])').evaluateAll(slots => slots.map(slot => (slot as HTMLElement).dataset.name));
    expect(shown.at(-1)).toBe('Boop');
    expect(shown).not.toContain('Glitch');
  });

  test('the Lip sync tile opens Settings › Lip sync without a phone history entry', async ({ page }) => {
    await page.goto('/?demo');
    await offline(page);
    await tiles(page).getByRole('button', { name: /Lip sync$/ }).click();
    await expect(panel(page, 'lip')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Lip sync', level: 2 }).first()).toBeVisible();
    expect(await historyLevel(page)).toBe(1);
    await page.goBack();
    await expect(page.locator('main')).toBeVisible();
    await expect(settingsButton(page)).toBeFocused();
  });

  test('the lip meter holds still under reduced motion and ticks without it', async ({ browser }) => {
    for (const reducedMotion of ['reduce', 'no-preference'] as const) {
      const context = await browser.newContext({ viewport: PHONE, reducedMotion });
      const page = await context.newPage();
      await preparePage(page);
      await page.goto('/?demo');
      await connect(page);
      const reading = page.locator('[aria-labelledby=quickTitle] [data-name="Lip sync"] button span').first();
      const seen = new Set<string>();
      for (let i = 0; i < 8; i++) {
        seen.add(await reading.innerText());
        await page.waitForTimeout(150);
      }
      if (reducedMotion === 'reduce') expect(seen.size).toBe(1);
      else expect(seen.size).toBeGreaterThan(1);
      await context.close();
    }
  });
});

test.describe('Settings navigation', () => {
  test('phone: list and category are history levels, Back walks them in order', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/?demo');
    await offline(page);
    await settingsButton(page).click();
    await expect(page.locator('main')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeFocused();
    expect(await historyLevel(page)).toBe(1);
    await expect(category(page, 'display')).toContainText('80%');
    await expect(category(page, 'cooling')).toContainText('35%');

    await category(page, 'motion').click();
    expect(await historyLevel(page)).toBe(2);
    await expect(panel(page, 'motion')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back to Settings' })).toBeVisible();
    // Pager moves within the level.
    await page.getByRole('button', { name: /Next.*Cooling fan/ }).click();
    await expect(panel(page, 'cooling')).toBeVisible();
    expect(await historyLevel(page)).toBe(2);

    await page.goBack();
    await expect(category(page, 'cooling')).toBeVisible();
    await expect(category(page, 'cooling')).toBeFocused();
    await page.goBack();
    await expect(page.locator('main')).toBeVisible();
    await expect(settingsButton(page)).toBeFocused();
    expect(await historyLevel(page)).toBe(0);
  });

  test('desktop: categories beside the list, one history level; the home mark closes Settings', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/?demo');
    await offline(page);
    await settingsButton(page).click();
    await expect(panel(page, 'display')).toBeVisible();
    await expect(category(page, 'display')).toHaveAttribute('aria-current', 'page');
    await category(page, 'device').click();
    await expect(panel(page, 'device')).toBeVisible();
    await expect(page.locator('#category-title')).toBeFocused();
    expect(await historyLevel(page)).toBe(1);
    // Narrowing past 760px keeps the category and switches to the phone detail.
    await page.setViewportSize(PHONE);
    await expect(page.getByRole('button', { name: 'Back to Settings' })).toBeVisible();
    await page.setViewportSize(DESKTOP);
    await page.getByRole('button', { name: 'KMMX Control Panel, go to Face' }).click();
    await expect(page.locator('main')).toBeVisible();
    expect(await historyLevel(page)).toBe(0);
  });
});

test.describe('Settings categories', () => {
  test.use({ viewport: DESKTOP });
  test.beforeEach(async ({ page }) => {
    await page.goto('/?demo');
    await connect(page);
    await settingsButton(page).click();
  });

  test('Display & colors: zones, palettes, fine tune and effect', async ({ page }) => {
    const display = panel(page, 'display');
    await display.getByRole('button', { name: /^Horn/ }).click();
    await expect(display.getByRole('slider', { name: 'Horn brightness' })).toBeVisible();
    await expect(display.getByRole('slider', { name: 'Face brightness' })).toBeHidden();

    await display.getByRole('button', { name: 'Ice blue' }).click();
    await expect(display.getByRole('button', { name: 'Ice blue' })).toHaveAttribute('aria-pressed', 'true');
    await idle(page);
    await display.locator('#led').fill('#123456');
    await expect(display.getByText('#123456')).toBeVisible();
    await expect(display.getByRole('button', { name: 'Ice blue' })).toHaveAttribute('aria-pressed', 'false');
    await idle(page);
    await display.getByRole('button', { name: 'New palette from current colors' }).click();
    await expect(display.getByRole('status').filter({ hasText: 'Added custom 1.' })).toBeVisible();
    await expect(display.getByRole('button', { name: 'Custom 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await display.getByRole('button', { name: 'New palette from current colors' }).click();
    await expect(display.getByText('This palette is already saved.')).toBeVisible();
    await display.getByRole('button', { name: 'Remove custom 1' }).click();
    await expect(display.getByText('Custom 1 removed.')).toBeVisible();

    await expect(display.getByRole('slider', { name: 'Speed' })).toBeHidden();
    await display.getByRole('button', { name: /^Dual/ }).first().click();
    await expect(display.getByRole('slider', { name: 'Speed' })).toBeVisible();
    await idle(page);
  });

  test('Lip sync: gate, sample, mouth shapes, tuning and the switch', async ({ page }) => {
    await category(page, 'lip').click();
    const lip = panel(page, 'lip');
    await expect(lip.getByText('Sample readings · no microphone access')).toBeVisible();
    const gate = lip.getByRole('slider', { name: 'Noise gate' });
    await gate.focus();
    await page.keyboard.press('ArrowRight');
    await expect(gate).toHaveAttribute('aria-valuenow', '701');
    await expect(device(page)).toHaveAccessibleName('KMMX V4 · Updating settings…');
    await idle(page);

    await lip.getByRole('button', { name: 'Play sample' }).click();
    await expect(lip.getByRole('button', { name: 'Pause sample' })).toBeVisible();
    await lip.getByRole('button', { name: 'Pause sample' }).click();

    await expect(lip.getByRole('slider', { name: 'AH sensitivity' })).toBeHidden();
    await lip.getByRole('button', { name: 'Edit mouth shape sensitivity' }).click();
    await expect(lip.getByRole('slider', { name: 'AH sensitivity' })).toBeVisible();

    await lip.getByRole('button', { name: 'Smooth' }).click();
    await expect(lip.getByRole('button', { name: 'Smooth' })).toHaveAttribute('aria-pressed', 'true');
    await idle(page);

    await lip.getByRole('button', { name: 'Lip sync' }).click();
    await idle(page);
    await expect(lip.getByText('Lip sync is off.')).toBeVisible();
    // Every card but Status goes inert.
    await expect(lip.locator('section[inert]')).toHaveCount(3);
    await expect(category(page, 'lip')).toContainText('Off');
  });

  test('Motion & gestures: gestures, recenter and the glitch preview', async ({ page }) => {
    await category(page, 'motion').click();
    const motion = panel(page, 'motion');
    await expect(motion.getByText('12°')).toBeVisible();
    await motion.getByRole('button', { name: 'Recenter' }).click();
    await expect(motion.getByText('-8°').or(motion.getByText('−8°'))).toHaveCount(0);
    await idle(page);
    const boop = motion.getByRole('button', { name: 'Boop' });
    const before = await boop.getAttribute('aria-pressed');
    await boop.click();
    await expect(boop).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
    await idle(page);
    await motion.getByRole('button', { name: 'Trigger glitch' }).click();
    await expect(motion.getByRole('status').filter({ hasText: /^Glitch preview · \d+%$/ })).toBeVisible();
    await expect(motion.getByRole('status').filter({ hasText: 'Ready' })).toBeVisible({ timeout: 2000 });
  });

  test('Cooling fan: power, presets and fine-tune', async ({ page }) => {
    await category(page, 'cooling').click();
    const cooling = panel(page, 'cooling');
    await cooling.getByRole('button', { name: 'Max' }).click();
    await expect(cooling.getByText('Max · running')).toBeVisible();
    await idle(page);
    await cooling.getByRole('button', { name: 'Fan power' }).click();
    await expect(cooling.getByText('Fan stopped')).toBeVisible();
    await expect(category(page, 'cooling')).toContainText('Off');
    await idle(page);
    await cooling.getByRole('button', { name: 'Fan power' }).click();
    await expect(cooling.locator('strong')).toHaveText('100%');
  });

  test('Device information: ID, maker note and Bluetooth details', async ({ page }) => {
    await category(page, 'device').click();
    const info = panel(page, 'device');
    await info.getByRole('button', { name: /Device ID/ }).click();
    await expect(info.getByText('KQ3X9FPZ7LMA2BWC1DE4GH==')).toBeVisible();
    const firmware = info.getByRole('button', { name: /Firmware commit/ });
    for (let i = 0; i < 7; i++) await firmware.click();
    await expect(info.getByRole('heading', { name: 'Made with care by Kimmix' })).toBeVisible();
    await expect(info.getByRole('button', { name: 'Close note' })).toBeFocused();
    await info.getByRole('button', { name: 'Close note' }).click();
    await expect(firmware).toBeFocused();

    await info.getByText('Bluetooth details').click();
    await expect(info.locator('#ble-details dl > div')).toHaveCount(15);
    await info.getByRole('button', { name: 'Refresh values' }).click();
    await expect(info.getByText(/^Values refreshed at /)).toBeVisible();
  });
});

test.describe('dialogs and demo controls', () => {
  test.use({ viewport: PHONE });

  test('device dialog traps focus and returns it to the device button', async ({ page }) => {
    await page.goto('/?demo');
    await offline(page);
    await device(page).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'KMMX V4' });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('dialog[open]') || document.activeElement === document.body)).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(device(page)).toBeFocused();
    // Offline: Restart is unavailable and Reconnect connects.
    await device(page).click();
    await expect(dialog.getByRole('button', { name: 'Reconnect' })).toBeVisible();
  });

  test('restart confirm, lose connection and reconnect', async ({ page }) => {
    await page.goto('/?demo');
    await connect(page);
    await device(page).click();
    await page.getByRole('button', { name: 'Restart', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Restart KMMX V4?' });
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await confirm.getByRole('button', { name: 'Restart' }).click();
    await expect(page.locator('#info').getByRole('button', { name: 'Restart', exact: true })).toBeFocused();
    await expect(device(page)).toHaveAccessibleName(/Restarting|Disconnected|Connecting/);
    await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected', { timeout: 5000 });
    await closeDialog(page);

    await openSimulate(page);
    await page.getByRole('button', { name: 'Lose connection' }).click();
    const lost = page.getByRole('dialog', { name: 'Device disconnected' });
    await expect(lost).toBeVisible();
    await expect(lost.getByRole('button', { name: 'Reconnect' })).toBeFocused();
    await expect(page.locator('body')).toHaveClass(/offline/);
    await lost.getByRole('button', { name: 'Reconnect' }).click();
    await expect(device(page)).toHaveAccessibleName('KMMX V4 · Connected', { timeout: 5000 });
  });

  test('fail next change, offer an update, and capability toggles', async ({ page }) => {
    await page.goto('/?demo');
    await connect(page);
    const dialog = await openSimulate(page);
    await dialog.getByRole('button', { name: 'Fail next change' }).click();
    await expect(dialog.getByRole('button', { name: 'Fail next change' })).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Fan fitted' }).click();
    await dialog.getByRole('button', { name: 'Face size support' }).click();
    // Offer an update closes the device dialog (as in the mockup), so it goes last.
    await dialog.getByRole('button', { name: 'Offer an update' }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    await expect(page.getByRole('button', { name: 'Update ready — refresh panel' })).toBeVisible();
    await expect(page.locator('[data-name="Fan"]')).toBeHidden();
    await page.getByRole('button', { name: 'Heart', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(/couldn.t|failed|try again/i);

    await page.setViewportSize(DESKTOP);
    await settingsButton(page).click();
    await expect(category(page, 'cooling')).toBeHidden();
    await expect(panel(page, 'display').getByRole('heading', { name: 'Face size' })).toBeHidden();
  });
});

test.describe('keyboard, sticky regions and touch', () => {
  test('tab order reaches header, preview and tiles with a visible focus ring', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/?demo');
    await offline(page);
    await page.locator('.skip-link').focus();
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      if (i) await page.keyboard.press('Tab');
      order.push(await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const style = getComputedStyle(el);
        const ring = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 || style.boxShadow !== 'none';
        return (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40) + (ring ? '' : ' [no ring]');
      }));
    }
    // The skip link was focused by script after a mouse click, so it shows itself instead of a ring.
    expect(order.slice(0, 4)).toEqual(['Skip to controls [no ring]', 'KMMX Control Panel, go to Face', 'KMMX V4 · Disconnected', 'Settings']);
    expect(order.slice(1).filter(name => name.endsWith('[no ring]'))).toEqual([]);
  });

  test('phone: header hides while scrolling down, preview and the library head stay stuck', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/?demo');
    await offline(page);
    const preview = page.locator('main canvas').first();
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(400);
    expect(await page.locator('header').evaluate(el => el.className)).toMatch(/condensed/);
    const top = (await preview.boundingBox())!.y;
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(400);
    expect(Math.abs((await preview.boundingBox())!.y - top)).toBeLessThan(80);
    expect((await preview.boundingBox())!.y).toBeGreaterThanOrEqual(-1);
  });

  test('desktop Settings: the category list stays beside a long category', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await page.goto('/?demo');
    await offline(page);
    await settingsButton(page).click();
    const nav = page.getByRole('navigation', { name: 'Settings categories' });
    const before = (await nav.boundingBox())!.y;
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(400);
    const after = (await nav.boundingBox())!.y;
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThanOrEqual(before);
  });

  test('touch: dragging a sliding pill and the noise gate', async ({ browser }) => {
    const context = await browser.newContext({ viewport: DESKTOP, hasTouch: true });
    const page = await context.newPage();
    await preparePage(page);
    await page.goto('/?demo');
    await connect(page);
    await settingsButton(page).click();
    await category(page, 'lip').click();
    const cdp = await context.newCDPSession(page);
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
      for (let step = 1; step <= 8; step++) {
        const point = { x: from.x + (to.x - from.x) * step / 8, y: from.y + (to.y - from.y) * step / 8 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };

    const lip = panel(page, 'lip');
    const response = lip.getByRole('group', { name: 'Response' });
    await response.scrollIntoViewIfNeeded();
    const natural = (await response.getByRole('button', { name: 'Natural' }).boundingBox())!;
    const smooth = (await response.getByRole('button', { name: 'Smooth' }).boundingBox())!;
    await drag({ x: natural.x + natural.width / 2, y: natural.y + natural.height / 2 }, { x: smooth.x + smooth.width / 2, y: smooth.y + smooth.height / 2 });
    await expect(response.getByRole('button', { name: 'Smooth' })).toHaveAttribute('aria-pressed', 'true');
    await idle(page);

    // The gauge only shows the level (1.0); the history's marker sets the gate.
    const history = lip.getByRole('img', { name: 'Microphone history and noise gate activity' });
    await history.scrollIntoViewIfNeeded();
    const box = (await history.boundingBox())!;
    await drag({ x: box.x + box.width / 2, y: box.y + box.height * .8 }, { x: box.x + box.width / 2, y: box.y + box.height * .4 });
    await expect(lip.getByRole('slider', { name: 'Noise gate' })).not.toHaveAttribute('aria-valuenow', '700');
    await idle(page);
    await context.close();
  });
});

test('Boop calibration simulates distance and limits draggable thresholds in demo', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/?demo');
  await connect(page);
  await settingsButton(page).click();
  await category(page, 'motion').click();
  const motion = panel(page, 'motion');
  const sensor = motion.getByLabel('Simulated distance');
  await expect(motion.getByRole('button', { name: 'Live · 5 s' })).toBeVisible();
  await expect(motion.getByRole('button', { name: 'Curve', exact: true })).toBeVisible();
  await sensor.press('Home');
  const raw = motion.getByRole('button', { name: 'Show raw distance trace' });
  await expect(raw).toContainText('0 mm');
  await expect(motion.getByText('249 mm')).toBeVisible();
  await raw.click();
  await expect(motion.getByText('249 mm')).toHaveCount(0);
  await raw.click();
  await motion.getByRole('button', { name: 'Curve', exact: true }).click();
  await expect(raw).toBeDisabled();
  await motion.getByRole('button', { name: 'Live · 5 s' }).click();
  await expect(raw).toHaveAttribute('aria-pressed', 'true');
  await expect(motion.getByRole('button', { name: 'Play simulation' })).toBeVisible();
  const activation = motion.getByRole('slider', { name: 'Activation', exact: true });
  await activation.hover();
  await page.mouse.down();
  await page.mouse.move(200, 1, { steps: 5 });
  await page.mouse.up();
  await expect(activation).toHaveAttribute('aria-valuenow', '899');
  await motion.getByRole('button', { name: 'Apply', exact: true }).click();
  await motion.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(motion.getByText('Calibrated · Saved')).toBeVisible();
  await motion.getByRole('button', { name: 'Play simulation' }).click();
  await expect(sensor).not.toHaveValue('0');
});

test('Boop auto calibration learns in demo and requires Apply before Save', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/?demo');
  await connect(page);
  await settingsButton(page).click();
  await category(page, 'motion').click();
  const motion = panel(page, 'motion');
  await motion.getByRole('button', { name: 'Auto calibrate' }).click();
  const play = motion.getByRole('button', { name: 'Play simulation' });
  if (await play.isVisible()) await play.click();
  await expect(motion.getByText('Test calibration')).toBeVisible({ timeout: 20000 });
  await expect(motion.getByText('8 accepted · 2 ignored')).toBeVisible();
  const save = motion.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  await motion.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(motion.getByText('Calibrated · Saved')).toBeVisible();
});
