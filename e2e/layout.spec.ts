import { expect, test } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

// The dock spans the phone's width: it must leave EUMETSAT's credit readable (UX-09 in the audit).
// With every geographic layer on, the credit is at its longest (LAY-01).
for (const layers of [false, true]) {
  test(`on a phone the time dock leaves the attribution visible${layers ? ', every credit shown' : ''}`, async ({ page }) => {
    await stubImagery(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(viewLink({
      currentTime: '2026-12-19T15:30',
      language: 'fr',
      mapOptions: { showBorders: layers, showFranceDepartments: layers, showCities: layers },
    }));
    const attribution = page.locator('.leaflet-control-attribution');
    await expect(attribution).toContainText(layers ? 'IGN 2026' : 'EUMETSAT');
    for (const toggle of [null, 'Afficher actions']) {
      if (toggle) await page.getByRole('button', { name: toggle, exact: true }).click();
      const dock = await page.getByTestId('time-dock').boundingBox();
      const credit = await attribution.boundingBox();
      expect(dock!.y + dock!.height, toggle ?? 'closed').toBeLessThanOrEqual(credit!.y);
    }
  });
}
