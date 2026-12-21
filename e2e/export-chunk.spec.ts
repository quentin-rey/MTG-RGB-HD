import { expect, test } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

const VIEW = { currentTime: '2026-12-19T12:00', language: 'fr', activeLayers: { rgb: true, vis: false, ir: false } };
const EXPORT_CHUNK = /\/assets\/dualMapExport-[^/]*\.js/;

// The export is out of the main bundle (OPT-04 in the audit) and fetched once the map has drawn.
test('the export code is fetched only after the map has drawn', async ({ page }) => {
  await stubImagery(page);
  let tilesBefore = -1;
  let tiles = 0;
  page.on('response', (response) => {
    if (response.url().startsWith('https://view.eumetsat.int/')) tiles += 1;
  });
  page.on('request', (request) => {
    if (EXPORT_CHUNK.test(request.url()) && tilesBefore < 0) tilesBefore = tiles;
  });
  await page.goto(viewLink(VIEW));
  await expect.poll(() => tilesBefore).toBeGreaterThan(0);
});

// Offline at the wrong moment: the map lives without the export, and an export asked for once the
// network is back works without a reload.
test('a failed fetch of the export code spares the map, and the next export tries again', async ({ page }) => {
  await stubImagery(page);
  let failed = 0;
  await page.route(EXPORT_CHUNK, async (route) => {
    failed += 1;
    await route.abort();
  });
  await page.goto(viewLink(VIEW));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await expect.poll(() => failed).toBeGreaterThan(0);
  await page.unroute(EXPORT_CHUNK);

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
});
