import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import { centerColor, maxChannelGap } from './pixels';
import { stubImagery, viewLink } from './wms';

/**
 * An export must look like the map it was made from. Both renderers read their filter values from
 * dualMapViewerShared.ts; this checks the result on actual pixels, at slider values where the two
 * used to disagree (saturation past 124 % in RGB+VIS, the HD setting where it is not shown).
 */
async function screenAndExport(page: Page, snapshot: Record<string, unknown>) {
  await stubImagery(page);
  await page.goto(viewLink({
    currentTime: '2026-12-19T12:00',
    language: 'fr',
    mapOptions: { showBorders: false, showCities: false, showFranceDepartments: false },
    ...snapshot,
  }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await expect(page.getByText(/Chargement des tuiles/)).toHaveCount(0);
  // Let the tiles' fade-in finish before reading the screen.
  await page.waitForTimeout(600);

  const map = page.locator('.leaflet-container');
  const screen = await centerColor(page, await map.screenshot());

  await page.keyboard.press('d');
  const downloadButton = page.getByRole('button', { name: /^Télécharger/ }).last();
  await expect(downloadButton).toBeEnabled();
  // One file, the one showing every active layer: with several kinds ticked the download is a ZIP.
  const boxes = page.getByRole('checkbox');
  const count = await boxes.count();
  for (let index = 0; index < count; index += 1) {
    const box = boxes.nth(index);
    const label = await box.evaluate((element) => element.closest('label')?.textContent ?? '');
    const isComposite = count === 1 || label.includes('+');
    if ((await box.isChecked()) !== isComposite) await box.setChecked(isComposite);
  }
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const exported = await centerColor(page, await readFile(await download.path()));
  return { screen, exported };
}

const CASES: Array<[string, Record<string, unknown>]> = [
  ['RGB at maximum saturation', { activeLayers: { rgb: true, vis: false, ir: false }, rgbSaturation: 2 }],
  ['RGB+VIS at maximum saturation', { activeLayers: { rgb: true, vis: true, ir: false }, rgbSaturation: 2 }],
  ['RGB with HD left on', { activeLayers: { rgb: true, vis: false, ir: false }, hdEnhanceEnabled: true, hdEnhanceStrength: 1, hdEnhanceSharpen: 1, hdEnhanceSaturationAdjust: 30 }],
];

for (const [name, snapshot] of CASES) {
  test(`the export matches the map: ${name}`, async ({ page }) => {
    const { screen, exported } = await screenAndExport(page, snapshot);
    expect(maxChannelGap(screen, exported), `map ${screen.join(', ')}, export ${exported.join(', ')}`).toBeLessThanOrEqual(3);
  });
}
