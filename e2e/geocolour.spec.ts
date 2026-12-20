import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import { centerColor, maxChannelGap } from './pixels';
import { stubImagery, viewLink } from './wms';

/**
 * GeoColour is a product shown on its own: no blend, no night fallback, no RGB or VIS adjustment.
 * The GEO button switches to it, a layer button switches back to the composite.
 */
const GEOCOLOUR = 'mtg_fd:rgb_geocolour';
const FIRETEMP = 'mtg_fd:rgb_firetemperature';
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

test('the GEO button shows GeoColour alone, and a layer button goes back', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T12:00', activeLayers: { rgb: true, vis: true, ir: false } });
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  await button('GEO').click();
  await expect(button('GEO')).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['RGB', 'VIS', 'IR']) await expect(button(name)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Couche: GeoColour')).toBeVisible();
  await expect.poll(() => wms.requests().some((request) => request.layer === GEOCOLOUR)).toBe(true);
  await expect(page.locator('.geocolour-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.locator('.rgb-layer-tiles, .vis-overlay-layer-tiles-rgb-hd')).toHaveCount(0);

  // Only the map options are left in the adjustments: nothing for RGB or VIS acts on GeoColour.
  await page.getByTitle("Ajustements d'image").click();
  await expect(page.getByText('Saturation Couleurs (RGB)')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await button('VIS').click();
  await expect(button('GEO')).toHaveAttribute('aria-pressed', 'false');
  await expect(button('VIS')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('RGB')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Couche: VIS')).toBeVisible();
});

// Rule 1: the export renders like the map, night included. GeoColour has no night fallback.
// Fires stay on: like borders and cities, they are drawn over every product, GeoColour included.
test('a GeoColour export at night matches the map', async ({ page }) => {
  const wms = await open(page, {
    currentTime: '2026-12-19T22:00',
    baseProduct: 'geocolour',
    activeLayers: { rgb: true, vis: true, ir: false },
    fireHotspotEnabled: true,
  });
  await expect.poll(() => wms.requests().some((request) => request.layer === FIRETEMP)).toBe(true);
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  await expect(page.getByText(/Affiché en IR/)).toHaveCount(0);
  await page.waitForTimeout(600);
  const screen = await centerColor(page, await page.locator('.leaflet-container').screenshot());

  await page.keyboard.press('d');
  const boxes = page.getByRole('checkbox');
  await expect(boxes).toHaveCount(1);
  await expect(boxes.first()).toBeChecked();
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  expect(download.suggestedFilename()).toMatch(/^GEOCOLOUR_/);
  const exported = await centerColor(page, await readFile(await download.path()));
  expect(maxChannelGap(screen, exported), `screen ${screen}, export ${exported}`).toBeLessThanOrEqual(3);
});

test('a link chooses the product, and a link made before products shows the composite', async ({ page }) => {
  await open(page, { currentTime: '2026-12-19T12:00', baseProduct: 'geocolour', activeLayers: { rgb: true, vis: false, ir: false } });
  await expect(page.getByRole('button', { name: 'GEO', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // This browser now remembers GeoColour; an old link, without the field, still means the composite.
  await page.goto(viewLink({ ...VIEW, currentTime: '2026-12-19T12:00', activeLayers: { rgb: true, vis: false, ir: false } }));
  await expect(page.getByRole('button', { name: 'GEO', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'RGB', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.goto(viewLink({ ...VIEW, currentTime: '2026-12-19T12:00', baseProduct: 'fog', activeLayers: { rgb: true, vis: false, ir: false } }));
  await expect(page.getByRole('button', { name: 'RGB', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a GeoColour animation asks for compact images, and the product is locked while it plays', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T12:00', baseProduct: 'geocolour', activeLayers: { rgb: true, vis: true, ir: false } });
  const mark = wms.imageRequests();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 30_000 });
  const frames = wms.requests().slice(mark).filter((request) => request.width > 256);
  expect(frames.length).toBeGreaterThan(0);
  expect(frames.every((request) => request.layer === GEOCOLOUR && request.format === 'image/vnd.jpeg-png'), JSON.stringify(frames)).toBe(true);

  // Rule 8: the product cannot change under a running animation, the GEO button sits in the inert bar.
  const geoIsInert = await page.getByRole('button', { name: 'GEO', exact: true })
    .evaluate((element) => element.closest('[inert]') !== null);
  expect(geoIsInert).toBe(true);
});
