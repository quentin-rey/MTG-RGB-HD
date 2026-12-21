import { expect, test, type Page } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

const VIEW = { currentTime: '2026-12-19T12:00', language: 'fr', activeLayers: { rgb: true, vis: true, ir: false } };

async function open(page: Page) {
  await stubImagery(page);
  await page.goto(viewLink(VIEW));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
}

const timeSlider = (page: Page) => page.getByRole('slider', { name: /heure/i });

// WCAG 2.1.4: one-letter shortcuts can be turned off (A11Y-08 in the audit).
test('the single-key shortcuts can be turned off from the Help window, and stay off', async ({ page }) => {
  await open(page);
  const info = page.getByRole('heading', { name: 'À propos', level: 2 });
  await page.keyboard.press('i');
  await expect(info).toBeVisible();
  await page.keyboard.press('i');
  await expect(info).toHaveCount(0);

  await page.getByTitle('Raccourcis clavier').first().click();
  const toggle = page.getByRole('checkbox', { name: /Raccourcis à une touche/ });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Raccourcis clavier' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('mtg_shortcuts_enabled'))).toBe('false');

  await page.reload();
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  for (const key of ['i', '?', 'a', 'd']) await page.keyboard.press(key);
  await expect(info).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Raccourcis clavier' })).toHaveCount(0);
  // The arrows are not character keys: they still move the time.
  await expect(timeSlider(page)).toHaveAttribute('aria-valuetext', /12:00/);
  await page.keyboard.press('ArrowRight');
  await expect(timeSlider(page)).toHaveAttribute('aria-valuetext', /12:10/);
});

// The map focused from the keyboard pans with every arrow (A11Y-12 in the audit).
test('with the map focused, the arrows pan the map and leave the time alone', async ({ page }) => {
  await open(page);
  const map = page.locator('.leaflet-container');
  const center = () => map.evaluate((element) => {
    const pane = element.querySelector('.leaflet-map-pane') as HTMLElement;
    return getComputedStyle(pane).transform;
  });
  await map.focus();
  const before = await center();
  await page.keyboard.press('ArrowRight');
  await expect.poll(center).not.toBe(before);
  await expect(timeSlider(page)).toHaveAttribute('aria-valuetext', /12:00/);

  // Focus elsewhere, the arrows step the time again.
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ArrowRight');
  await expect(timeSlider(page)).toHaveAttribute('aria-valuetext', /12:10/);
});

// A11Y-11 in the audit.
test('with reduced motion, panels and the map stop animating', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await expect(page.locator('.leaflet-container')).not.toHaveClass(/leaflet-fade-anim/);
  const duration = await page.getByRole('button', { name: 'RGB', exact: true }).evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(parseFloat(duration)).toBeLessThan(0.001);
});

test('without reduced motion, the map keeps its animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page);
  await expect(page.locator('.leaflet-container')).toHaveClass(/leaflet-fade-anim/);
});

// WCAG 2.5.8 on a phone: every control at least 24 px (A11Y-07 in the audit). The attribution's
// links are inline text, which the criterion leaves out.
test('on a phone the controls are at least 24 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await open(page);
  const tooSmall = () => page.evaluate(() => [...document.querySelectorAll('button, select, input[type="range"], label:has(> input[type="checkbox"])')]
    .filter((element) => !element.closest('.leaflet-control-attribution'))
    .map((element) => ({ element, box: element.getBoundingClientRect() }))
    .filter(({ box }) => box.width > 0 && (box.width < 24 || box.height < 24))
    .map(({ element, box }) => `${element.tagName} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 30)}" ${Math.round(box.width)}x${Math.round(box.height)}`));

  await page.getByRole('button', { name: 'Afficher actions' }).click();
  expect(await tooSmall()).toEqual([]);
  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Pluie', exact: true }).check();
  expect(await tooSmall()).toEqual([]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('s');
  expect(await tooSmall()).toEqual([]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('d');
  await expect(page.locator('#export-resolution')).toBeVisible();
  expect(await tooSmall()).toEqual([]);
});
