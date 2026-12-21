import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

/**
 * Borders, departments and cities ship with the app (OPT-03, LAY-02 in the audit) and each one's
 * source is credited while it is shown, on the map and in the export (LAY-01).
 */
const VIEW = { currentTime: '2026-12-19T12:00', language: 'fr', activeLayers: { rgb: true, vis: false, ir: false } };
const ALL_ON = { showBorders: true, showFranceDepartments: true, showCities: true };

/** Every request that leaves the app for a host other than EUMETSAT's. */
function watchForeignRequests(page: Page): string[] {
  const foreign: string[] = [];
  page.on('request', (request) => {
    const { hostname } = new URL(request.url());
    if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== 'view.eumetsat.int') foreign.push(request.url());
  });
  return foreign;
}

/** Pixels much brighter than the stubbed imagery: the white lines, the labels and the badges. */
async function brightPixels(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let count = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index] + data[index + 1] + data[index + 2] > 480) count += 1;
    }
    return count;
  }, png.toString('base64'));
}

async function exportPng(page: Page): Promise<Buffer> {
  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const file = await readFile(await download.path());
  await page.keyboard.press('Escape');
  return file;
}

test('the geographic layers load from the app itself, and each credits its source while shown', async ({ page }) => {
  const foreign = watchForeignRequests(page);
  await stubImagery(page);
  const data = page.waitForResponse(/\/data\/departments\.json$/);
  await page.goto(viewLink({ ...VIEW, mapOptions: ALL_ON }));
  expect((await data).ok()).toBe(true);

  // One SVG path per line layer, drawn from the decoded data.
  const paths = page.locator('.leaflet-overlay-pane path');
  await expect(paths).toHaveCount(2);
  for (const path of await paths.all()) expect((await path.getAttribute('d'))!.length).toBeGreaterThan(1000);
  await expect(page.locator('.leaflet-marker-pane .city-label').first()).toBeAttached();

  const attribution = page.locator('.leaflet-control-attribution');
  await expect(attribution).toContainText('EUMETSAT');
  await expect(attribution).toContainText('Natural Earth');
  await expect(attribution).toContainText('© IGN 2026');

  await page.getByTitle("Ajustements d'image").click();
  await page.getByLabel('Départements (France)', { exact: true }).uncheck();
  await expect(attribution).not.toContainText('IGN');
  // Borders and cities share the credit: it goes only once neither is shown.
  await page.getByLabel('Frontières', { exact: true }).uncheck();
  await expect(attribution).toContainText('Natural Earth');
  await page.getByLabel('Villes', { exact: true }).uncheck();
  await expect(attribution).not.toContainText('Natural Earth');

  expect(foreign).toEqual([]);
});

test('the export draws the borders and departments it credits', async ({ page }) => {
  await stubImagery(page);
  await page.goto(viewLink({ ...VIEW, mapOptions: { showBorders: false, showFranceDepartments: false, showCities: false } }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  const without = await brightPixels(page, await exportPng(page));

  await page.goto(viewLink({ ...VIEW, mapOptions: { showBorders: true, showFranceDepartments: true, showCities: false } }));
  await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(2);
  const withLines = await brightPixels(page, await exportPng(page));

  // About 50 000 more with the lines drawn; the longer watermark alone adds about 4 000.
  expect(withLines - without).toBeGreaterThan(20000);
});
