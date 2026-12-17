import { expect, test } from '@playwright/test';

test('built preview loads the app on the pairing splash', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/?demo');
  await expect(page.getByRole('heading', { name: 'Tap to pair' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'KMMX Control Panel', exact: false }).first()).toBeAttached();
  expect(errors).toEqual([]);
});
