import { expect, test } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

// WebKit can run the app before its stylesheet has arrived. The map was then created 0 px high, and
// Leaflet kept that height: tiles missing, and no borders in the export.
test('a stylesheet that arrives late does not leave the map without height', async ({ page }) => {
  await stubImagery(page);
  await page.route(/\/assets\/.*\.css$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await page.goto(viewLink({ currentTime: '2026-12-19T12:00', activeLayers: { rgb: true, vis: false, ir: false } }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();

  // The tiles reach the four corners of the map.
  await expect.poll(() => page.locator('.leaflet-container').evaluate((map) => {
    const box = map.getBoundingClientRect();
    const tiles = Array.from(map.querySelectorAll('.leaflet-tile'), (tile) => tile.getBoundingClientRect());
    return box.height > 0 && [box.left + 1, box.right - 1].every((x) => [box.top + 1, box.bottom - 1].every((y) => (
      tiles.some((tile) => tile.left <= x && tile.right >= x && tile.top <= y && tile.bottom >= y)
    )));
  })).toBe(true);
});
