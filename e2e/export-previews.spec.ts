import { expect, test } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

// Closing the export with Escape or a click outside used to keep its previews in memory until the
// next opening (FCT-08 in the audit, rule 12).
test('closing the export in any way releases its previews', async ({ page }) => {
  await page.addInitScript(() => {
    const revoked: string[] = [];
    (window as unknown as { __revoked: string[] }).__revoked = revoked;
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (url: string) => { revoked.push(url); revoke(url); };
  });
  await stubImagery(page);
  await page.goto(viewLink({ currentTime: '2026-12-19T12:00', language: 'fr', activeLayers: { rgb: true, vis: true, ir: false } }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();

  const previews = page.locator('img[src^="blob:"].object-cover');
  const revoked = () => page.evaluate(() => (window as unknown as { __revoked: string[] }).__revoked);
  for (const close of ['Escape', 'outside'] as const) {
    await page.keyboard.press('d');
    await expect.poll(() => previews.count()).toBeGreaterThan(0);
    const urls = await previews.evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
    if (close === 'Escape') await page.keyboard.press('Escape');
    else await page.mouse.click(5, 300);
    await expect(page.locator('#export-resolution')).toHaveCount(0);
    await expect.poll(async () => {
      const list = await revoked();
      return urls.every((url) => list.includes(url));
    }, { message: close }).toBe(true);
  }
});
