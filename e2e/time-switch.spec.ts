import { expect, test } from '@playwright/test';

import { STUB_COLOR, solidPng, viewLink } from './wms';

const SLOW_TIME = '2026-12-19T12:00:00.000Z';
const DELAY_MS = 3000;

/**
 * When the time changes, the base layer keeps the previous frame on screen until the new one is
 * cached, then switches. The canvas layers (fires, cloud-only IR) used to switch at once: with a
 * slow server, fires of the new time sat over the base of the old one for seconds (FCT-05 in the
 * audit). Every layer must change together.
 */
test('every layer switches to a new time together', async ({ page }) => {
  const png = solidPng(256, 256, STUB_COLOR);
  await page.route(/^https:\/\/view\.eumetsat\.int\//, async (route) => {
    const url = new URL(route.request().url());
    const param = (name: string) => url.searchParams.get(name) ?? url.searchParams.get(name.toUpperCase());
    if (param('request') !== 'GetMap') return route.abort();
    if (param('time') === SLOW_TIME) await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png })
      .catch(() => {});
  });
  await page.route(/^https:\/\/raw\.githubusercontent\.com\//, (route) => route.abort());

  await page.goto(viewLink({
    currentTime: '2026-12-19T11:50',
    language: 'fr',
    activeLayers: { rgb: true, vis: false, ir: true },
    fireHotspotEnabled: true,
    mapOptions: { showBorders: false, showCities: false, showFranceDepartments: false },
  }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  await expect(page.locator('.fire-hotspot-layer-tiles')).toHaveCount(1);
  await expect(page.locator('.ir-cloud-only-layer-tiles')).toHaveCount(1);
  // The fire thresholds are debounced, and the debounce rebuilds the fire layer once, at the same
  // time, 400 ms after start: let it pass so it is not mistaken for the switch.
  await page.waitForTimeout(1000);

  // When each piece first shows the new time: a new canvas layer in the DOM, or a base tile whose
  // URL carries the new time.
  await page.evaluate((slowTime) => {
    const marks: Record<string, number> = {};
    (window as unknown as { __marks: typeof marks }).__marks = marks;
    const encoded = encodeURIComponent(slowTime);
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          const now = performance.now();
          if (node.classList.contains('fire-hotspot-layer-tiles')) marks.fires ??= now;
          if (node.classList.contains('ir-cloud-only-layer-tiles')) marks.cloudOnlyIr ??= now;
          const images = node instanceof HTMLImageElement ? [node] : [...node.querySelectorAll('img')];
          if (images.some((image) => image.src.includes(encoded) || image.src.includes(slowTime))) marks.base ??= now;
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }, SLOW_TIME);

  await page.getByRole('button', { name: '+10m', exact: true }).click();
  await expect.poll(() => page.evaluate(() => Object.keys((window as unknown as { __marks: object }).__marks).length), {
    timeout: 20_000,
  }).toBe(3);

  const marks = await page.evaluate(() => (window as unknown as { __marks: Record<string, number> }).__marks);
  const describe = `base at ${Math.round(marks.base)} ms, fires at ${Math.round(marks.fires)} ms, cloud-only IR at ${Math.round(marks.cloudOnlyIr)} ms`;
  expect(marks.fires, describe).toBeGreaterThanOrEqual(marks.base - 50);
  expect(marks.cloudOnlyIr, describe).toBeGreaterThanOrEqual(marks.base - 50);
});
