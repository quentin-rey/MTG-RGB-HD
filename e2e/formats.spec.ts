import { expect, test } from '@playwright/test';

import { PREVIEW_SIZE, stubImagery, viewLink, type ImageRequest } from './wms';

/**
 * The animation and the export previews fetch RGB and VIS as image/vnd.jpeg-png, about ten times
 * lighter; the still export keeps PNG so that "PNG (sans perte)" stays lossless, and IR is a
 * palette image that stays PNG everywhere (OPT-01 in the audit). The stub answers PNG to every
 * request, so the format is checked on the requests themselves.
 */
const COMPACT = 'image/vnd.jpeg-png';
const isColour = (request: ImageRequest) => /rgb_truecolour|vis06/.test(request.layer);
const isIr = (request: ImageRequest) => /ir105/.test(request.layer);

test('animation and previews ask for compact images, the still export for PNG', async ({ page }) => {
  // Previews, a still export and a three-layer animation in one test: WebKit on CI took 35 to
  // 59 s of the 60 s budget and began to fail. The format is all this checks, so the animation is
  // rendered at the smallest size, and the budget is tripled.
  test.slow();
  const wms = await stubImagery(page);
  await page.goto(viewLink({
    currentTime: '2026-12-19T12:00',
    activeLayers: { rgb: true, vis: true, ir: true },
    language: 'fr',
    playbackQuality: 960,
    mapOptions: { showBorders: false, showCities: false, showFranceDepartments: false },
  }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  const since = (count: number) => wms.requests().slice(count);

  // Previews, rendered when the export window opens.
  let mark = wms.imageRequests();
  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  await expect.poll(() => since(mark).filter(isColour).length).toBeGreaterThan(0);
  const previews = since(mark);
  expect(previews.filter(isColour).every((request) => request.format === COMPACT), JSON.stringify(previews)).toBe(true);
  expect(previews.filter(isIr).every((request) => request.format === 'image/png')).toBe(true);

  // The still export.
  mark = wms.imageRequests();
  await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const still = since(mark);
  expect(still.filter(isColour).length).toBeGreaterThan(0);
  expect(still.every((request) => request.format === 'image/png'), JSON.stringify(still)).toBe(true);
  await page.keyboard.press('Escape');

  // The animation.
  mark = wms.imageRequests();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 90_000 });
  const frames = since(mark).filter((request) => request.width > PREVIEW_SIZE);
  expect(frames.filter(isColour).length).toBeGreaterThan(0);
  expect(frames.filter(isColour).every((request) => request.format === COMPACT), JSON.stringify(frames)).toBe(true);
  expect(frames.filter(isIr).every((request) => request.format === 'image/png')).toBe(true);
});
