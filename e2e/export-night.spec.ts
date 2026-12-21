import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import { centerColor, maxChannelGap } from './pixels';
import { PREVIEW_SIZE, stubImagery, viewLink } from './wms';

const GEOCOLOUR = 'mtg_fd:rgb_geocolour';
const IR = 'mtg_fd:ir105_hrfi';
const RGB = 'mtg_fd:rgb_truecolour';
const VIS = 'mtg_fd:vis06_hrfi';
// Central France: on 19 December the sun crosses 1.5° there at about 15:50 UTC.
const VIEW = {
  language: 'fr',
  mapView: { lat: 46.5, lng: 2.5, zoom: 5 },
  mapOptions: { showBorders: false, showCities: false, showFranceDepartments: false },
};

async function open(page: Page, snapshot: Record<string, unknown>) {
  const wms = await stubImagery(page);
  await page.goto(viewLink({ ...VIEW, ...snapshot }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  return wms;
}

// At night every kind but IR is drawn as its stand-in: a pack of all of them repeated the same
// picture (UX-05 in the audit). Only the composite on the map starts ticked.
test('at night the export window ticks only the composite on the map', async ({ page }) => {
  await open(page, { currentTime: '2026-12-19T22:00', activeLayers: { rgb: true, vis: true, ir: false } });

  await page.keyboard.press('d');
  const boxes = page.getByRole('checkbox');
  await expect(boxes).toHaveCount(3);
  const ticked = await boxes.evaluateAll((elements) => elements
    .filter((element) => (element as HTMLInputElement).checked)
    .map((element) => element.closest('label')?.textContent?.trim() ?? ''));
  expect(ticked).toHaveLength(1);
  expect(ticked[0]).toContain('+');
});

// Without IR, the stand-in is GeoColour, on the map and in the file alike (rule 1). The stub
// answers every layer with one colour, so the requests are what tells GeoColour from IR.
test('at night RGB+VIS shows GeoColour, and exports it', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T22:00', activeLayers: { rgb: true, vis: true, ir: false } });
  await expect(page.getByText('Nuit : affiché en GeoColour')).toBeVisible();
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  await expect(page.locator('.geocolour-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  const mapLayers = new Set(wms.requests().map((request) => request.layer));
  expect(mapLayers.has(GEOCOLOUR)).toBe(true);
  for (const layer of [IR, RGB, VIS]) expect(mapLayers.has(layer), layer).toBe(false);
  await page.waitForTimeout(600);
  const screen = await centerColor(page, await page.locator('.leaflet-container').screenshot());

  await page.keyboard.press('d');
  await expect(page.getByText(/rendues en GeoColour, et un badge/)).toBeVisible();
  const mark = wms.imageRequests();
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const exportLayers = wms.requests().slice(mark).filter((request) => request.width > PREVIEW_SIZE).map((request) => request.layer);
  expect(exportLayers, JSON.stringify(exportLayers)).toEqual([GEOCOLOUR]);
  const exported = await centerColor(page, await readFile(await download.path()));
  expect(maxChannelGap(screen, exported), `screen ${screen}, export ${exported}`).toBeLessThanOrEqual(3);
});

// With IR selected, the stand-in stays raw IR: the user asked for it.
test('at night VIS+IR keeps raw IR', async ({ page }) => {
  const wms = await open(page, { currentTime: '2026-12-19T22:00', activeLayers: { rgb: false, vis: true, ir: true } });
  await expect(page.getByText('Nuit : affiché en IR 10.5')).toBeVisible();
  await expect(page.locator('.ir-base-layer-tiles .leaflet-tile-loaded').first()).toBeVisible();
  expect(wms.requests().some((request) => request.layer === GEOCOLOUR)).toBe(false);
});

// The animation decides frame by frame, like the map at each time: daylight frames are RGB+VIS,
// frames after dusk are GeoColour, all of them compact.
test('an animation across dusk switches to GeoColour after sunset', async ({ page }) => {
  const wms = await open(page, {
    currentTime: '2026-12-19T17:00',
    activeLayers: { rgb: true, vis: true, ir: false },
    playbackPreset: '3h',
    playbackFps: 12,
  });
  const mark = wms.imageRequests();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 30_000 });
  const frames = wms.requests().slice(mark).filter((request) => request.width > PREVIEW_SIZE);
  const layers = new Set(frames.map((request) => request.layer));
  expect([...layers].sort(), JSON.stringify(frames)).toEqual([GEOCOLOUR, RGB, VIS].sort());
  expect(frames.every((request) => request.format === 'image/vnd.jpeg-png'), JSON.stringify(frames)).toBe(true);
});

// Rule 2: under GeoColour at night nothing for RGB or VIS acts, so those controls go, with a
// line saying why. With IR, VIS still lies over the raw IR base and keeps its controls.
test('at night without IR the RGB and VIS adjustments give way to one hint line', async ({ page }) => {
  await open(page, { currentTime: '2026-12-19T22:00', activeLayers: { rgb: true, vis: true, ir: false } });
  await page.getByTitle("Ajustements d'image").click();
  await expect(page.getByTestId('adjustments-night-hint')).toBeVisible();
  for (const label of ['Saturation Couleurs (RGB)', 'Contraste VIS (Nuages)']) {
    await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  }
  await expect(page.getByLabel('Frontières')).toBeVisible();

  await page.goto(viewLink({ ...VIEW, currentTime: '2026-12-19T12:00', activeLayers: { rgb: true, vis: true, ir: false } }));
  await page.getByTitle("Ajustements d'image").click();
  await expect(page.getByTestId('adjustments-night-hint')).toHaveCount(0);
  await expect(page.getByLabel('Saturation Couleurs (RGB)', { exact: true })).toBeVisible();

  await page.goto(viewLink({ ...VIEW, currentTime: '2026-12-19T22:00', activeLayers: { rgb: false, vis: true, ir: true } }));
  await page.getByTitle("Ajustements d'image").click();
  await expect(page.getByTestId('adjustments-night-hint')).toHaveCount(0);
  await expect(page.getByLabel('Contraste VIS (Nuages)', { exact: true })).toBeVisible();
});
