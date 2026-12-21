import { expect, test, type Page } from '@playwright/test';

import { PREVIEW_SIZE, stubImagery, viewLink } from './wms';

/**
 * Lightning is an overlay: drawn over any base, always as a transparent PNG, and never asked for
 * before its first image (the time dimension would answer with that first image instead).
 * The stub answers every layer with an opaque picture, so these tests read the requests, never
 * the pixels.
 */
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

const lightningRequests = (wms: Awaited<ReturnType<typeof stubImagery>>, from = 0) => (
  wms.requests().slice(from).filter((request) => request.layer === LIGHTNING)
);

// Fires and lightning share one button, so the 375 px bar does not grow with each overlay. It
// turns blue with one dot per overlay drawn.
test('the overlays button switches fires and lightning, and shows which are on', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T12:00', activeLayers: { rgb: true, vis: false, ir: false } });
  const button = page.getByRole('button', { name: 'Calques', exact: true });
  await expect(page.getByTestId('overlay-dots')).toHaveCount(0);

  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await page.getByLabel('Points chauds (feux)').check();
  await page.getByRole('checkbox', { name: 'Foudre', exact: true }).check();
  await expect(page.getByTestId('overlay-dots').locator('span')).toHaveCount(2);
  await expect.poll(() => wms.requests().some((request) => request.layer === 'mtg_fd:rgb_firetemperature')).toBe(true);
  await expect.poll(() => lightningRequests(wms).length).toBeGreaterThan(0);

  // The adjustments keep the map layers only.
  await page.keyboard.press('Escape');
  await page.getByTitle("Ajustements d'image").click();
  await expect(page.getByLabel('Frontières')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Foudre', exact: true })).toHaveCount(0);
});

test('the lightning box draws the layer as a transparent PNG, with its legend', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T12:00', activeLayers: { rgb: true, vis: false, ir: false } });
  expect(lightningRequests(wms)).toHaveLength(0);

  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Foudre', exact: true }).check();
  await expect(page.getByTestId('overlay-legend-lightning')).toBeVisible();
  await expect(page.locator('.overlay-lightning-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  const requests = lightningRequests(wms);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every((request) => request.format === 'image/png'), JSON.stringify(requests)).toBe(true);

  await page.getByRole('checkbox', { name: 'Foudre', exact: true }).uncheck();
  await expect(page.locator('.overlay-lightning-layer-tiles')).toHaveCount(0);
});

test('lightning lies over GeoColour too, and a link carries it', async ({ page }) => {
  // RGB+VIS at night: GeoColour stands in.
  const wms = await open(page, { currentTime: '2026-12-19T22:00', activeLayers: { rgb: true, vis: true, ir: false }, overlays: ['lightning'] });
  await expect(page.locator('.overlay-lightning-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.locator('.geocolour-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  expect(lightningRequests(wms).length).toBeGreaterThan(0);

  // This browser now remembers lightning; a link made before overlays still means none.
  await page.goto(viewLink({ ...VIEW, currentTime: '2026-12-19T22:00', activeLayers: { rgb: true, vis: false, ir: false } }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.locator('.overlay-lightning-layer-tiles')).toHaveCount(0);
});

test('before its first image, lightning is neither asked for nor offered', async ({ page }) => {
  const wms = await open(page, { currentTime: '2025-01-01T12:00', overlays: ['lightning'], activeLayers: { rgb: true, vis: false, ir: false } });
  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Foudre', exact: true })).toBeDisabled();
  await expect(page.getByText('Pas de données avant le 30/05/2025')).toBeVisible();

  await page.keyboard.press('Escape');
  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  expect(lightningRequests(wms)).toHaveLength(0);
});

// Stepping across the first image: the map shows the older time until the new one is ready, and
// lightning must not be asked for that older time meanwhile.
test('stepping past its first image, lightning is only asked for times that have one', async ({ page }) => {
  const wms = await open(page, { currentTime: '2025-05-30T14:50', overlays: ['lightning'], activeLayers: { rgb: true, vis: false, ir: false } });
  await page.getByRole('button', { name: '+10m', exact: true }).click();
  await expect(page.locator('.overlay-lightning-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  const times = [...new Set(lightningRequests(wms).map((request) => request.time))];
  expect(times).toEqual(['2025-05-30T15:00:00.000Z']);
});

test('the export and the animation fetch lightning as a transparent PNG', async ({ page }) => {
  const wms = await open(page, {
    currentTime: '2026-12-19T12:00',
    overlays: ['lightning'],
    activeLayers: { rgb: true, vis: false, ir: false },
    playbackPreset: '3h',
    playbackFps: 12,
  });

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const beforeExport = wms.imageRequests();
  await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const exported = lightningRequests(wms, beforeExport).filter((request) => request.width > PREVIEW_SIZE);
  expect(exported).toHaveLength(1);
  expect(exported[0].format).toBe('image/png');
  await page.keyboard.press('Escape');

  const beforeAnimation = wms.imageRequests();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 30_000 });
  const frames = wms.requests().slice(beforeAnimation).filter((request) => request.width > PREVIEW_SIZE);
  const lightningFrames = frames.filter((request) => request.layer === LIGHTNING);
  expect(lightningFrames.length).toBeGreaterThan(1);
  expect(lightningFrames.every((request) => request.format === 'image/png'), JSON.stringify(lightningFrames)).toBe(true);
  // The satellite frames themselves stay compact: only the overlay is lossless.
  expect(frames.some((request) => request.layer !== LIGHTNING && request.format === 'image/vnd.jpeg-png')).toBe(true);
});
