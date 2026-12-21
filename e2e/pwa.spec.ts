import { expect, test, type Page } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

/** The service worker keeps the app on the device, and only the app (FCT-10 in the audit). */
test.use({ serviceWorkers: 'allow' });

async function visitTwice(page: Page) {
  await stubImagery(page.context());
  await page.goto('');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
}

const keptFiles = (page: Page) => page.evaluate(async () => {
  const names = await caches.keys();
  const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
  return { names, urls: requests.flat().map(({ url }) => url) };
});

test('a visited app starts without network, share links included', async ({ page, context }) => {
  await visitTwice(page);
  await context.setOffline(true);
  await page.goto(viewLink({ currentTime: '2026-12-19T12:00', language: 'en' }));
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await expect(page.getByLabel(/Image time \(UTC\)|Heure de l'image \(UTC\)/)).toHaveValue(String(12 * 60));
});

test('only the app is kept, never the imagery', async ({ page }) => {
  await visitTwice(page);
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  const { names, urls } = await keptFiles(page);
  expect(names).toHaveLength(1);
  expect(urls.length).toBeGreaterThan(5);
  const origin = new URL(page.url()).origin;
  expect(urls.filter((url) => !url.startsWith(origin))).toEqual([]);
  expect(urls.filter((url) => url.includes('borders'))).toEqual([]);
});

test('the manifest and its icons are what an install needs', async ({ page, request }) => {
  await stubImagery(page);
  await page.goto('');
  const manifest = await (await request.get('site.webmanifest')).json() as { icons: Array<{ src: string; purpose?: string }> };
  expect(manifest.icons.some(({ purpose }) => purpose === 'maskable')).toBe(true);
  for (const { src } of manifest.icons) expect((await request.get(src)).status(), src).toBe(200);
});
