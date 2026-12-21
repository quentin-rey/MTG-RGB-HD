import { expect, test, type Page } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

/**
 * Rain is the second entry of the overlay registry: the same rules as lightning (transparent PNG,
 * nothing before its first image, drawn by the map, the export and the animation), and drawn under
 * lightning. The stub answers every layer with an opaque picture: these tests read the requests.
 */
const RAIN = 'mtg_fd:h40b';
const LIGHTNING = 'mtg_fd:li_afa';
const VIEW = {
  language: 'fr',
  mapOptions: { showBorders: false, showCities: false, showFranceDepartments: false },
};

async function open(page: Page, snapshot: Record<string, unknown>) {
  const wms = await stubImagery(page);
  await page.goto(viewLink({ ...VIEW, ...snapshot }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  return wms;
}

test('the rain box draws the layer as a transparent PNG under lightning, with its legend', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T12:00', overlays: ['lightning'], activeLayers: { rgb: true, vis: false, ir: false } });
  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await page.getByLabel('Pluie').check();
  await expect(page.getByTestId('overlay-legend-precipitation')).toBeVisible();
  await expect(page.locator('.overlay-precipitation-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  const rain = wms.requests().filter((request) => request.layer === RAIN);
  expect(rain.length).toBeGreaterThan(0);
  expect(rain.every((request) => request.format === 'image/png'), JSON.stringify(rain)).toBe(true);

  const zIndex = (selector: string) => page.locator(selector).evaluate((element) => Number(getComputedStyle(element).zIndex));
  expect(await zIndex('.overlay-precipitation-layer-tiles')).toBeLessThan(await zIndex('.overlay-lightning-layer-tiles'));
});

test('before its first image, rain is neither asked for nor offered, while lightning is', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-07-01T12:00', overlays: ['precipitation', 'lightning'], activeLayers: { rgb: true, vis: false, ir: false } });
  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await expect(page.getByLabel('Pluie')).toBeDisabled();
  await expect(page.getByText('Pas de données avant le 23/07/2026')).toBeVisible();
  await expect(page.getByLabel('Foudre')).toBeChecked();
  await expect.poll(() => wms.requests().some((request) => request.layer === LIGHTNING)).toBe(true);
  expect(wms.requests().some((request) => request.layer === RAIN)).toBe(false);
});

test('the export and the animation fetch rain as a transparent PNG', async ({ page }) => {
  const wms = await open(page, {
    currentTime: '2026-12-19T12:00',
    overlays: ['precipitation'],
    activeLayers: { rgb: true, vis: false, ir: false },
    playbackPreset: '3h',
    playbackFps: 12,
  });

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const beforeExport = wms.imageRequests();
  await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const exported = wms.requests().slice(beforeExport).filter((request) => request.layer === RAIN && request.width > 256);
  expect(exported).toHaveLength(1);
  expect(exported[0].format).toBe('image/png');
  await page.keyboard.press('Escape');

  const beforeAnimation = wms.imageRequests();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 30_000 });
  const frames = wms.requests().slice(beforeAnimation).filter((request) => request.layer === RAIN && request.width > 256);
  expect(frames.length).toBeGreaterThan(1);
  expect(frames.every((request) => request.format === 'image/png'), JSON.stringify(frames)).toBe(true);
});
