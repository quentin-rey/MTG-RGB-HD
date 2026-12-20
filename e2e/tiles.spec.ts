import { expect, test, type Page, type Route } from '@playwright/test';

import { STUB_COLOR, solidPng, viewLink } from './wms';

const VIEW = {
  currentTime: '2026-12-19T12:00',
  language: 'fr',
  activeLayers: { rgb: true, vis: false, ir: false },
  mapOptions: { showBorders: false, showCities: false, showFranceDepartments: false },
};

/** Serves every GetMap through `answer`, and refuses everything else, as stubImagery does. */
async function routeImagery(page: Page, answer: (route: Route, index: number) => Promise<void>) {
  let index = 0;
  await page.route(/^https:\/\/view\.eumetsat\.int\//, async (route) => {
    const url = new URL(route.request().url());
    const request = url.searchParams.get('request') ?? url.searchParams.get('REQUEST');
    if (request !== 'GetMap') return route.abort();
    await answer(route, index++);
  });
  await page.route(/^https:\/\/raw\.githubusercontent\.com\//, (route) => route.abort());
}

const png = solidPng(256, 256, STUB_COLOR);
const fulfill = (route: Route) => route
  .fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png })
  .catch(() => {});

// With every tile failing, the map used to stay black with nothing to say why (UX-01 in the audit).
test('failing imagery shows a banner, and retrying brings the map back', async ({ page }) => {
  let failing = true;
  await routeImagery(page, (route) => (failing ? route.abort() : fulfill(route)));
  await page.goto(viewLink(VIEW));

  const banner = page.getByRole('alert').filter({ hasText: /Images indisponibles/ });
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.leaflet-tile-loaded')).toHaveCount(0);

  failing = false;
  await banner.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await expect(banner).toHaveCount(0);
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
});

// Under the rate limit tiles trickle in for longer than the 12 s watchdog, which used to close the
// loading indicator with tiles still on their way (UX-02 in the audit).
test('the loading indicator stays while tiles are still arriving', async ({ page }) => {
  test.setTimeout(60_000);
  let lastAnsweredAt = 0;
  let inFlight = 0;
  await routeImagery(page, async (route, index) => {
    inFlight += 1;
    // Waves 2 s apart, up to 16 s: never 12 s without a tile, but well past 12 s in all.
    const delay = index < 3 ? 0 : 2000 + (index % 8) * 2000;
    await new Promise((resolve) => setTimeout(resolve, delay));
    lastAnsweredAt = Date.now();
    await fulfill(route);
    inFlight -= 1;
  });
  const start = Date.now();
  await page.goto(viewLink(VIEW));

  // The visible indicator, not its screen-reader announcement.
  const indicator = page.locator('span').filter({ hasText: /^Chargement des tuiles/ });
  await expect(indicator).toBeVisible();
  await expect(indicator).toHaveCount(0, { timeout: 40_000 });
  const closedAt = Date.now();
  await expect.poll(() => inFlight, { timeout: 30_000 }).toBe(0);
  expect(lastAnsweredAt - start, 'the stub should spread the tiles past 12 s').toBeGreaterThan(13_000);
  expect(closedAt, `closed ${Math.round((lastAnsweredAt - closedAt) / 1000)} s before the last tile`).toBeGreaterThanOrEqual(lastAnsweredAt);
});
