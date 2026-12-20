import { expect, test } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

// At night every kind but IR is drawn as the same IR stand-in: a pack of all of them repeated one
// picture three times (UX-05 in the audit). Only the composite on the map starts ticked.
test('at night the export window ticks only the composite on the map', async ({ page }) => {
  await stubImagery(page);
  await page.goto(viewLink({
    currentTime: '2026-12-19T22:00',
    activeLayers: { rgb: true, vis: true, ir: false },
    language: 'fr',
  }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();

  await page.keyboard.press('d');
  const boxes = page.getByRole('checkbox');
  await expect(boxes).toHaveCount(3);
  const ticked = await boxes.evaluateAll((elements) => elements
    .filter((element) => (element as HTMLInputElement).checked)
    .map((element) => element.closest('label')?.textContent?.trim() ?? ''));
  expect(ticked).toHaveLength(1);
  expect(ticked[0]).toContain('+');
});
