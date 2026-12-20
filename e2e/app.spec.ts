import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

/** Records Content-Security-Policy violations: a host missing from the policy breaks the live site only. */
async function watchPage(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  await page.exposeFunction('__reportCspViolation', (text: string) => problems.push(`CSP: ${text}`));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __reportCspViolation: (text: string) => void })
        .__reportCspViolation(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  return problems;
}

const ERROR_SCREEN = /Une erreur est survenue|Something went wrong/;

test('the production build starts and draws satellite tiles', async ({ page }) => {
  const problems = await watchPage(page);
  const wms = await stubImagery(page);

  await page.goto(viewLink({ currentTime: '2026-12-19T12:00', activeLayers: { rgb: true, vis: true, ir: false } }));

  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  expect(wms.imageRequests()).toBeGreaterThan(0);
  await expect(page.getByRole('heading', { name: ERROR_SCREEN })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a share link restores its time and layers', async ({ page }) => {
  await stubImagery(page);

  await page.goto(viewLink({ currentTime: '2026-12-19T15:30', activeLayers: { rgb: false, vis: false, ir: true }, language: 'fr' }));

  await expect(page.locator('input[type="date"]').first()).toHaveValue('2026-12-19');
  await expect(page.getByRole('slider', { name: /heure/i })).toHaveAttribute('aria-valuetext', /15:30/);
  await expect(page.getByRole('button', { name: 'IR', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'RGB', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('a damaged share link still opens the app', async ({ page }) => {
  const problems = await watchPage(page);
  await stubImagery(page);

  for (const link of [
    '?view=%%%not-a-link',
    viewLink({ activeLayers: null, currentTime: '2026-02-31T25:99', rgbSaturation: 'lots', mapOptions: 3 }),
  ]) {
    await page.goto(link);
    await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: ERROR_SCREEN })).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

// Safari used to ignore canvas filters, so every export came out unadjusted (FCT-01 in the audit).
test('an export applies the saturation setting to the pixels', async ({ page }) => {
  await stubImagery(page);
  await page.goto(viewLink({
    currentTime: '2026-12-19T12:00',
    activeLayers: { rgb: true, vis: false, ir: false },
    // Below the 1.8 ceiling both renderers apply (computeLayerFilterValues), so this checks the
    // filter itself; parity.spec.ts checks the ceiling.
    rgbSaturation: 1.6,
    language: 'fr',
  }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);

  const file = await readFile(await download.path());
  // Read back in the page: decoding a PNG in Node would need another dependency.
  const center = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, bitmap.width / 2, bitmap.height / 2, 1, 1, 0, 0, 1, 1);
    return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
  }, file.toString('base64'));

  // (120, 90, 60) through saturate(160%); unchanged pixels would mean the setting was dropped.
  const expected = [135, 87, 39];
  center.forEach((value, channel) => {
    expect(Math.abs(value - expected[channel]), `centre pixel ${center.join(', ')}, expected ${expected.join(', ')}`)
      .toBeLessThanOrEqual(1);
  });
});

// Errors used to go through window.alert, which blocks the page (UX-04 in the audit). They now
// show in the page and stay until dismissed.
test('a failed export shows an error the user can dismiss', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await stubImagery(page);
  await page.goto(viewLink({
    currentTime: '2026-12-19T12:00',
    activeLayers: { rgb: true, vis: false, ir: false },
    language: 'fr',
  }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  // From here on every image request fails, so the export cannot load its source.
  await page.route(/^https:\/\/view\.eumetsat\.int\//, (route) => route.abort());
  await downloadButton.click();

  // By test id: scripts/export-composite.ts watches for this banner to report app errors.
  const error = page.getByTestId('app-error');
  // The export retries each image a few times before it gives up.
  await expect(error).toBeVisible({ timeout: 30_000 });
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(error).toContainText(/export/i);
  // Still there after the share toast would have gone.
  await page.waitForTimeout(3000);
  await expect(error).toBeVisible();
  await error.getByRole('button', { name: 'Fermer' }).click();
  await expect(error).toHaveCount(0);
  expect(dialogs).toEqual([]);
});
