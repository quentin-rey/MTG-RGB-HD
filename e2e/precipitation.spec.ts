import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import { centerColor, maxChannelGap } from './pixels';
import { PREVIEW_SIZE, solidPng, STUB_COLOR, stubImagery, viewLink } from './wms';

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
  await page.getByRole('checkbox', { name: 'Pluie', exact: true }).check();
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
  await expect(page.getByRole('checkbox', { name: 'Pluie', exact: true })).toBeDisabled();
  await expect(page.getByText('Pas de données avant le 23/07/2026')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Foudre', exact: true })).toBeChecked();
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
    // The smallest frames: this test reads which layers are asked for, not how they look.
    playbackQuality: 960,
  });

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const beforeExport = wms.imageRequests();
  await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const exported = wms.requests().slice(beforeExport).filter((request) => request.layer === RAIN && request.width > PREVIEW_SIZE);
  expect(exported).toHaveLength(1);
  expect(exported[0].format).toBe('image/png');
  await page.keyboard.press('Escape');

  const beforeAnimation = wms.imageRequests();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 30_000 });
  const frames = wms.requests().slice(beforeAnimation).filter((request) => request.layer === RAIN && request.width > PREVIEW_SIZE);
  expect(frames.length).toBeGreaterThan(1);
  expect(frames.every((request) => request.format === 'image/png'), JSON.stringify(frames)).toBe(true);
});

test('rain is drawn at its opacity, the same on the map and in the export', async ({ page }) => {
  await stubImagery(page);
  // Rain alone comes back blue. Registered after the stub, this route answers first.
  const RAIN_COLOR: [number, number, number] = [0, 0, 255];
  await page.route(/^https:\/\/view\.eumetsat\.int\//, async (route) => {
    const url = new URL(route.request().url());
    const param = (name: string) => url.searchParams.get(name) ?? url.searchParams.get(name.toUpperCase());
    if (param('request') !== 'GetMap' || param('layers') !== RAIN) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: solidPng(Number(param('width')), Number(param('height')), RAIN_COLOR),
    });
  });
  const opacity = 0.3;
  await page.goto(viewLink({
    ...VIEW,
    currentTime: '2026-12-19T12:00',
    activeLayers: { rgb: true, vis: false, ir: false },
    // No saturation, so the imagery under the rain is the stub colour as sent.
    rgbSaturation: 1,
    overlays: ['precipitation'],
    overlayOpacity: { precipitation: opacity },
  }));
  await expect(page.locator('.overlay-precipitation-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  await page.waitForTimeout(600);

  const layerOpacity = await page.locator('.overlay-precipitation-layer-tiles').evaluate((element) => Number(getComputedStyle(element).opacity));
  expect(layerOpacity).toBeCloseTo(opacity, 2);
  const screen = await centerColor(page, await page.locator('.leaflet-container').screenshot());

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  const exported = await centerColor(page, await readFile(await download.path()));

  // Neither renderer may ignore the opacity: both must show the blend, not the rain or the imagery.
  const blend = STUB_COLOR.map((channel, index) => channel * (1 - opacity) + RAIN_COLOR[index] * opacity);
  expect(maxChannelGap(screen, blend), `map ${screen.join(', ')}, expected ${blend.join(', ')}`).toBeLessThanOrEqual(4);
  expect(maxChannelGap(screen, exported), `map ${screen.join(', ')}, export ${exported.join(', ')}`).toBeLessThanOrEqual(3);
});

test('the rain opacity slider moves the layer, is kept, and resets with the adjustments', async ({ page }) => {
  await open(page, { currentTime: '2026-12-19T12:00', overlays: ['precipitation'], activeLayers: { rgb: true, vis: false, ir: false } });
  const layer = page.locator('.overlay-precipitation-layer-tiles');
  const layerOpacity = () => layer.evaluate((element) => Number(getComputedStyle(element).opacity));
  await expect.poll(layerOpacity).toBeCloseTo(0.6, 2);

  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await page.getByLabel('Opacité (Pluie)').fill('0.9');
  await expect.poll(layerOpacity).toBeCloseTo(0.9, 2);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mtg_overlay_opacity'))).toContain('"precipitation":0.9');

  // Resetting the adjustments (R) puts it back to its default, like the fire opacity.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('r');
  await expect.poll(layerOpacity).toBeCloseTo(0.6, 2);
});

/** Which rain classes a request's style hides, by colour: the transparent floor under 0.001 aside. */
function hiddenClasses(sld: string): string[] {
  return [...sld.matchAll(/color="(#[0-9a-f]{6})" opacity="0"/g)].map(([, color]) => color).filter((color) => color !== '#000000');
}

test('the rain threshold goes to EUMETSAT as a style, on the map and in the export, is kept and resets', async ({ page }) => {
  const wms = await open(page, {
    currentTime: '2026-12-19T12:00', overlays: ['precipitation'], rainMinimum: 2, activeLayers: { rgb: true, vis: false, ir: false },
  });
  const rainTiles = () => wms.requests().filter((request) => request.layer === RAIN && request.width === 256);
  await expect.poll(() => rainTiles().length).toBeGreaterThan(0);
  expect(rainTiles().every((request) => hiddenClasses(request.sld).join() === '#ccffcc'), JSON.stringify(rainTiles()[0])).toBe(true);

  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await expect(page.getByTestId('rain-hidden-classes')).toBeVisible();
  const before = wms.imageRequests();
  // Third step: from 4 mm/h, the two palest classes are hidden.
  await page.getByLabel('Seuil (Pluie)').fill('2');
  await expect(page.getByText('≥ 4 mm/h')).toBeVisible();
  const moved = () => wms.requests().slice(before).filter((request) => request.layer === RAIN && request.width === 256);
  await expect.poll(() => moved().length).toBeGreaterThan(0);
  expect(moved().every((request) => hiddenClasses(request.sld).join() === '#ccffcc,#99e699')).toBe(true);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mtg_rain_minimum'))).toBe('4');

  await page.keyboard.press('Escape');
  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const beforeExport = wms.imageRequests();
  await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const exported = wms.requests().slice(beforeExport).filter((request) => request.layer === RAIN && request.width > PREVIEW_SIZE);
  expect(exported).toHaveLength(1);
  expect(hiddenClasses(exported[0].sld)).toEqual(['#ccffcc', '#99e699']);
  await page.keyboard.press('Escape');

  // Resetting the adjustments (R) puts the default back: hide below 2 mm/h.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('r');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mtg_rain_minimum'))).toBe('2');
});

// A link from before the threshold showed every class: whoever opens it sees what was shared.
test('a link without a rain threshold shows every class', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T12:00', overlays: ['precipitation'], activeLayers: { rgb: true, vis: false, ir: false } });
  const rainTiles = () => wms.requests().filter((request) => request.layer === RAIN && request.width === 256);
  await expect.poll(() => rainTiles().length).toBeGreaterThan(0);
  expect(rainTiles().every((request) => request.sld !== '' && hiddenClasses(request.sld).length === 0)).toBe(true);
  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await expect(page.getByText('Tout', { exact: true })).toBeVisible();
  await expect(page.getByTestId('rain-hidden-classes')).toHaveCount(0);
});

test('rain in multiply blends the same on the map and in the export', async ({ page }) => {
  await stubImagery(page);
  const RAIN_COLOR: [number, number, number] = [0, 0, 255];
  await page.route(/^https:\/\/view\.eumetsat\.int\//, async (route) => {
    const url = new URL(route.request().url());
    const param = (name: string) => url.searchParams.get(name) ?? url.searchParams.get(name.toUpperCase());
    if (param('request') !== 'GetMap' || param('layers') !== RAIN) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: solidPng(Number(param('width')), Number(param('height')), RAIN_COLOR),
    });
  });
  const opacity = 0.8;
  await page.goto(viewLink({
    ...VIEW,
    currentTime: '2026-12-19T12:00',
    activeLayers: { rgb: true, vis: false, ir: false },
    rgbSaturation: 1,
    overlays: ['precipitation'],
    overlayOpacity: { precipitation: opacity },
  }));
  await expect(page.locator('.overlay-precipitation-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  const blendGroup = page.getByRole('group', { name: 'Fusion (Pluie)' });
  await expect(blendGroup.getByRole('button', { name: 'Normale' })).toHaveAttribute('aria-pressed', 'true');
  await blendGroup.getByRole('button', { name: 'Produit' }).click();
  await expect(blendGroup.getByRole('button', { name: 'Produit' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mtg_overlay_blend'))).toContain('"precipitation":"multiply"');
  const layer = page.locator('.overlay-precipitation-layer-tiles');
  expect(await layer.evaluate((element) => getComputedStyle(element).mixBlendMode)).toBe('multiply');
  await page.keyboard.press('Escape');
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  await page.waitForTimeout(600);
  const screen = await centerColor(page, await page.locator('.leaflet-container').screenshot());

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const exported = await centerColor(page, await readFile(await download.path()));

  // Multiply darkens the imagery by the rain colour, then the opacity mixes that with the imagery.
  const expected = STUB_COLOR.map((channel, index) => channel * (1 - opacity) + (channel * RAIN_COLOR[index] / 255) * opacity);
  expect(maxChannelGap(screen, expected), `map ${screen.join(', ')}, expected ${expected.join(', ')}`).toBeLessThanOrEqual(4);
  expect(maxChannelGap(screen, exported), `map ${screen.join(', ')}, export ${exported.join(', ')}`).toBeLessThanOrEqual(3);

  // Resetting the adjustments (R) puts it back as published.
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('r');
  await expect.poll(() => layer.evaluate((element) => getComputedStyle(element).mixBlendMode)).toBe('normal');
});
