import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import { centerColor, maxChannelGap } from './pixels';
import { PREVIEW_SIZE, solidPng, stubImagery, viewLink } from './wms';

/**
 * Fog (Night Microphysics RGB) is a product shown alone, picked with the FOG button. It has images at
 * night only, and none from 10:00 to 13:50 UTC: GeoServer answers that window with an error. While
 * it has no image, fog stays selected and GeoColour is drawn, fetched and exported instead.
 */
const FOG = 'mtg_fd:rgb_fog';
const GEOCOLOUR = 'mtg_fd:rgb_geocolour';
const VIEW = {
  language: 'fr',
  mapOptions: { showBorders: false, showCities: false, showFranceDepartments: false },
};
// Northern Norway in December: the sun stays below the horizon all day, so fog is "night" even
// in its daily gap.
const POLAR_NIGHT = { lat: 70, lng: 20, zoom: 6 };

function inFogGap(time: string): boolean {
  const minute = time.slice(11, 16);
  return minute >= '10:00' && minute <= '13:50';
}

async function open(page: Page, snapshot: Record<string, unknown>) {
  const wms = await stubImagery(page);
  await page.goto(viewLink({ ...VIEW, ...snapshot }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  return wms;
}

test('the FOG button shows fog alone at night, and a layer button goes back', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T22:00', activeLayers: { rgb: true, vis: true, ir: false } });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  // GeoColour is not a choice any more: it comes in by itself at night.
  await expect(button('GEO')).toHaveCount(0);

  await button('FOG').click();
  await expect(button('FOG')).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['RGB', 'VIS', 'IR']) await expect(button(name)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Couche: Brouillard')).toBeVisible();
  await expect(page.locator('.fog-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  const fog = wms.requests().filter((request) => request.layer === FOG);
  expect(fog.length).toBeGreaterThan(0);
  expect(fog.every((request) => request.format === 'image/png'), JSON.stringify(fog)).toBe(true);
  await expect(page.getByText(/affiché en GeoColour/)).toHaveCount(0);

  // Nothing for RGB or VIS acts on fog: only the map options are left in the adjustments.
  await page.getByTitle("Ajustements d'image").click();
  await expect(page.getByText('Saturation Couleurs (RGB)')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await button('VIS').click();
  await expect(button('FOG')).toHaveAttribute('aria-pressed', 'false');
  await expect(button('VIS')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Couche: VIS')).toBeVisible();
});

test('a link chooses fog, and an old link to GeoColour or one made before products shows the composite', async ({ page }) => {
  await open(page, { currentTime: '2026-12-19T22:00', baseProduct: 'fog', activeLayers: { rgb: true, vis: false, ir: false } });
  await expect(page.getByRole('button', { name: 'FOG', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // This browser now remembers fog; a link without the field still means the composite.
  for (const snapshot of [{}, { baseProduct: 'geocolour' }]) {
    await page.goto(viewLink({ ...VIEW, currentTime: '2026-12-19T22:00', activeLayers: { rgb: true, vis: false, ir: false }, ...snapshot }));
    await expect(page.getByRole('button', { name: 'FOG', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: 'RGB', exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
});

test('by day, fog stays selected and GeoColour is drawn, and fog is never asked for', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T15:00', baseProduct: 'fog', activeLayers: { rgb: true, vis: true, ir: false } });
  await expect(page.getByRole('button', { name: 'FOG', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Jour : affiché en GeoColour')).toBeVisible();
  await expect(page.locator('.geocolour-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  expect(wms.requests().some((request) => request.layer === FOG)).toBe(false);

  await page.keyboard.press('d');
  await expect(page.getByText(/Le brouillard n'a pas d'image/)).toBeVisible();
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const before = wms.imageRequests();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  expect(download.suggestedFilename()).toMatch(/^FOG_/);
  const exported = wms.requests().slice(before).filter((request) => request.width > PREVIEW_SIZE);
  expect(exported.map((request) => request.layer)).toEqual([GEOCOLOUR]);
});

test('in its daily gap, fog is not asked for even at night, and a time step does not ask for it', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T09:50', baseProduct: 'fog', mapView: POLAR_NIGHT, activeLayers: { rgb: true, vis: true, ir: false } });
  await expect(page.locator('.fog-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.getByText(/affiché en GeoColour/)).toHaveCount(0);

  await page.getByRole('button', { name: '+10m', exact: true }).click();
  await expect(page.getByText("Pas d'image brouillard à cette heure : affiché en GeoColour")).toBeVisible();
  await expect(page.locator('.geocolour-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  const fogTimes = wms.requests().filter((request) => request.layer === FOG).map((request) => request.time);
  expect(fogTimes.filter(inFogGap), JSON.stringify(fogTimes)).toEqual([]);
  expect(wms.requests().some((request) => request.layer === GEOCOLOUR && request.time.startsWith('2026-12-19T10:00'))).toBe(true);
  await expect(page.getByRole('button', { name: 'FOG', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a fog export at night draws fog, the same as the map', async ({ page }) => {
  await stubImagery(page);
  // Fog alone comes back blue, so a GeoColour stand-in would show.
  await page.route(/^https:\/\/view\.eumetsat\.int\//, async (route) => {
    const url = new URL(route.request().url());
    const param = (name: string) => url.searchParams.get(name) ?? url.searchParams.get(name.toUpperCase());
    if (param('request') !== 'GetMap' || param('layers') !== FOG) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: solidPng(Number(param('width')), Number(param('height')), [0, 0, 255]),
    });
  });
  await page.goto(viewLink({ ...VIEW, currentTime: '2026-12-19T22:00', baseProduct: 'fog', activeLayers: { rgb: true, vis: true, ir: false } }));
  await expect(page.locator('.fog-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  await page.waitForTimeout(600);
  const screen = await centerColor(page, await page.locator('.leaflet-container').screenshot());

  await page.keyboard.press('d');
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  expect(download.suggestedFilename()).toMatch(/^FOG_/);
  const exported = await centerColor(page, await readFile(await download.path()));
  expect(maxChannelGap(screen, [0, 0, 255]), `map ${screen.join(', ')}`).toBeLessThanOrEqual(3);
  expect(maxChannelGap(screen, exported), `map ${screen.join(', ')}, export ${exported.join(', ')}`).toBeLessThanOrEqual(3);
});

test('an animation crossing 10:00 switches from fog to GeoColour frame by frame', async ({ page }) => {
  test.slow();
  const wms = await open(page, {
    currentTime: '2026-12-19T11:00',
    baseProduct: 'fog',
    mapView: POLAR_NIGHT,
    activeLayers: { rgb: true, vis: true, ir: false },
    playbackPreset: '3h',
    playbackFps: 12,
    playbackQuality: 960,
  });
  const mark = wms.imageRequests();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 60_000 });
  const frames = wms.requests().slice(mark).filter((request) => request.width > PREVIEW_SIZE);
  const fog = frames.filter((request) => request.layer === FOG);
  const geocolour = frames.filter((request) => request.layer === GEOCOLOUR);
  expect(fog.length, JSON.stringify(frames)).toBeGreaterThan(0);
  expect(geocolour.length, JSON.stringify(frames)).toBeGreaterThan(0);
  expect(fog.filter((request) => inFogGap(request.time)), JSON.stringify(fog)).toEqual([]);
  expect(geocolour.every((request) => inFogGap(request.time)), JSON.stringify(geocolour)).toBe(true);
  // Animation frames use compact sources, like the other colour images.
  expect(frames.every((request) => request.format === 'image/vnd.jpeg-png'), JSON.stringify(frames)).toBe(true);

  // Rule 8: the product cannot change under a running animation, the FOG button sits in the inert bar.
  const isInert = await page.getByRole('button', { name: 'FOG', exact: true })
    .evaluate((element) => element.closest('[inert]') !== null);
  expect(isInert).toBe(true);
});
