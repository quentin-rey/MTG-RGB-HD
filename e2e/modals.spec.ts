import { expect, test, type Locator, type Page } from '@playwright/test';

import { stubImagery, viewLink } from './wms';

/**
 * The Info, Help, Export and More options windows are modal (A11Y-04 in the audit): named
 * dialogs, focus inside on open, Tab kept inside, the page behind out of reach, focus back on the
 * button that opened them when they close.
 */
const VIEW = { currentTime: '2026-12-19T12:00', language: 'fr', activeLayers: { rgb: true, vis: false, ir: false } };

async function open(page: Page) {
  await stubImagery(page);
  await page.goto(viewLink(VIEW));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
}

const focusIsInside = (dialog: Locator) => dialog.evaluate((element) => element.contains(document.activeElement));

// Opened from the keyboard: Safari does not focus a clicked button, so after a click there is no
// opener to return to, as in the real browser.
async function checkModal(page: Page, opener: Locator, name: string) {
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect.poll(() => focusIsInside(dialog)).toBe(true);

  // The page behind is inert: no Tab, click or screen reader reaches it.
  expect(await page.locator('header').evaluate((element) => element.closest('[inert]') !== null)).toBe(true);
  expect(await page.locator('main').evaluate((element) => element.closest('[inert]') !== null)).toBe(true);

  // Forward and backward, Tab stays inside, wrapping around.
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let index = 0; index < 25; index += 1) {
      await page.keyboard.press(key);
      expect(await focusIsInside(dialog), `${name}: ${key} #${index + 1}`).toBe(true);
    }
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await page.locator('[inert]').count()).toBe(0);
}

test('the Info, Help and Export windows are modal on a computer', async ({ page }) => {
  await open(page);
  await checkModal(page, page.getByTitle('Informations', { exact: true }), 'À propos');
  await checkModal(page, page.getByTitle('Raccourcis clavier', { exact: true }), 'Raccourcis clavier');
  await checkModal(page, page.getByRole('button', { name: 'Exporter', exact: true }), 'Export');
});

test('the More options window is modal on a phone, and closes if the screen widens', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await open(page);
  const opener = page.getByRole('button', { name: 'Langue, thème, aide et informations' });
  await checkModal(page, opener, "Plus d'options");

  // Shown below `sm` only: widened past it, the window must go rather than leave the page inert.
  await opener.click();
  await expect(page.getByRole('dialog', { name: "Plus d'options" })).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 760 });
  await expect(page.getByRole('dialog', { name: "Plus d'options" })).toHaveCount(0);
  expect(await page.locator('[inert]').count()).toBe(0);
});

// Shortcuts and arrows do not act behind a window, nor open a second one over it: closing that one
// would have handed the page back under the other.
test('nothing acts behind an open window, and windows do not stack', async ({ page }) => {
  await open(page);
  const slider = page.getByRole('slider', { name: /heure/i });
  await expect(slider).toHaveAttribute('aria-valuetext', /12:00/);
  await page.keyboard.press('i');
  const info = page.getByRole('dialog', { name: 'À propos' });
  await expect(info).toBeVisible();
  for (const key of ['?', 'd', 'r', 'f', 'ArrowRight']) await page.keyboard.press(key);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect(await page.locator('header').evaluate((element) => element.closest('[inert]') !== null)).toBe(true);
  expect(await focusIsInside(info)).toBe(true);

  await page.keyboard.press('i');
  await expect(info).toHaveCount(0);
  expect(await page.locator('[inert]').count()).toBe(0);
  await expect(slider).toHaveAttribute('aria-valuetext', /12:00/);
  expect(await page.evaluate(() => localStorage.getItem('mtg_fire_hotspot_enabled'))).not.toBe('true');
});

// The error banner stays usable over an open export: a failed export shows it while its window
// stays open, and a native <dialog> would have made it inert.
test('the error banner over an open export can still be dismissed', async ({ page }) => {
  await open(page);
  await page.keyboard.press('d');
  const dialog = page.getByRole('dialog', { name: 'Export' });
  const downloadButton = dialog.getByRole('button', { name: /^Télécharger/ });
  await expect(downloadButton).toBeEnabled();
  await page.route(/^https:\/\/view\.eumetsat\.int\//, (route) => route.abort());
  await downloadButton.click();
  const error = page.getByTestId('app-error');
  await expect(error).toBeVisible({ timeout: 30_000 });
  expect(await error.evaluate((element) => element.closest('[inert]') === null)).toBe(true);
  await error.getByRole('button', { name: 'Fermer' }).click();
  await expect(error).toHaveCount(0);
});

// The confirmation shown when a gesture would end a running animation is modal too.
test('the leave-the-animation confirmation is modal, and Escape resumes', async ({ page }) => {
  await stubImagery(page);
  await page.goto(viewLink({ ...VIEW, playbackPreset: '3h', playbackFps: 12, playbackQuality: 960 }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 30_000 });

  // The control bar is inert anyway while an animation plays (Map2ControlBar): that one stays.
  const inertBefore = await page.locator('[inert]').count();
  await page.keyboard.press('l');
  const dialog = page.getByRole('dialog', { name: "Quitter l'animation\u202f?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: "Reprendre l'animation" })).toBeFocused();
  expect(await page.locator('header').evaluate((element) => element.closest('[inert]') !== null)).toBe(true);
  for (let index = 0; index < 5; index += 1) {
    await page.keyboard.press('Tab');
    expect(await focusIsInside(dialog)).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Mettre en pause')).toBeVisible();
  expect(await page.locator('[inert]').count()).toBe(inertBefore);
});
