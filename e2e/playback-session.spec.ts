import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import { PREVIEW_SIZE, stubImagery, viewLink } from './wms';

/** What starts, holds back and ends an animation session, around the animation itself. */
const VIEW = {
  currentTime: '2026-12-19T12:00',
  language: 'fr',
  activeLayers: { rgb: true, vis: false, ir: false },
  playbackPreset: '3h',
  playbackFps: 4,
  playbackQuality: 960,
};

async function startAnimation(page: Page) {
  const stub = await stubImagery(page);
  await page.goto(viewLink(VIEW));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  return { stub, play: () => page.getByRole('button', { name: /^Lire l'animation/ }).first().click() };
}

const timeSlider = (page: Page) => page.getByLabel("Heure de l'image (UTC)");
const frames = (page: Page) => page.locator('main img[src^="blob:"].object-cover');
const exitDialog = (page: Page) => page.getByRole('dialog', { name: "Quitter l'animation\u202f?" });

test('leaving the animation for another time shows that time', async ({ page }) => {
  const { play } = await startAnimation(page);
  await play();
  await expect(frames(page)).toBeVisible({ timeout: 30_000 });

  await timeSlider(page).fill(String(6 * 60));
  await exitDialog(page).getByRole('button', { name: 'Quitter', exact: true }).click();

  await expect(exitDialog(page)).toHaveCount(0);
  await expect(frames(page)).toHaveCount(0);
  await expect(timeSlider(page)).toHaveValue(String(6 * 60));
});

test('auto-update is suspended by an animation and given back after it', async ({ page }) => {
  const { play } = await startAnimation(page);
  const auto = page.getByRole('button', { name: 'Auto : mise à jour automatique des images' });
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  await play();
  await expect(frames(page)).toBeVisible({ timeout: 30_000 });
  await expect(auto).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: 'Quitter la lecture' }).click();
  await expect(frames(page)).toHaveCount(0);
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
});

test('replaying a closed animation renders nothing again', async ({ page }) => {
  const { stub, play } = await startAnimation(page);
  const rendered = () => stub.requests().filter(({ width }) => width > PREVIEW_SIZE).length;
  await play();
  await expect(frames(page)).toBeVisible({ timeout: 30_000 });
  const before = rendered();
  expect(before).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Quitter la lecture' }).click();
  await expect(frames(page)).toHaveCount(0);
  await play();
  await expect(frames(page)).toBeVisible();
  expect(rendered()).toBe(before);
});

// `F` changes the layer set, which drops the frames: the shortcut is locked like its button.
test('the one-letter shortcuts leave a running animation alone', async ({ page }) => {
  const { play } = await startAnimation(page);
  await play();
  await expect(frames(page)).toBeVisible({ timeout: 30_000 });

  await page.keyboard.press('f');
  await expect(page.getByRole('status').first()).not.toBeEmpty();
  await expect(frames(page)).toBeVisible();
});

for (const { format, magic } of [
  { format: 'GIF', magic: Buffer.from('GIF89a') },
  { format: 'WEBM', magic: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]) },
]) {
  test(`the animation on screen is saved as ${format} without rendering it again`, async ({ page }) => {
    const { stub, play } = await startAnimation(page);
    await play();
    await expect(frames(page)).toBeVisible({ timeout: 30_000 });
    const before = stub.requests().filter(({ width }) => width > PREVIEW_SIZE).length;

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: `Télécharger cette animation ${format}` }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(
      `MTG_ANIMATION_RGB_TRUE_COLOR_960px_2026-12-19_09-00_to_2026-12-19_12-00.${format.toLowerCase()}`,
    );
    const file = await readFile(await download.path());
    expect(file.subarray(0, magic.length).equals(magic)).toBe(true);
    expect(stub.requests().filter(({ width }) => width > PREVIEW_SIZE).length).toBe(before);
  });
}

// Recorded in real time, the video used to slow down with the page: a hidden tab's timers fire
// once a second at most, which is what this page's timers do from the click on.
test('a WebM made while timers are slowed keeps its speed', async ({ page, playwright }) => {
  const { play } = await startAnimation(page);
  await play();
  await expect(frames(page)).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    const original = window.setTimeout.bind(window);
    window.setTimeout = ((handler: () => void, delay = 0) => original(handler, Math.max(1000, delay))) as typeof window.setTimeout;
  });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Télécharger cette animation WEBM' }).click(),
  ]);
  const bytes = (await readFile(await download.path())).toString('base64');

  const readVideo = async (base64: string) => {
    const blob = new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: 'video/webm' });
    const element = document.createElement('video');
    element.muted = true;
    element.src = URL.createObjectURL(blob);
    const event = (name: string) => new Promise((resolve, reject) => {
      element.addEventListener(name, resolve, { once: true });
      element.addEventListener('error', () => reject(new Error(element.error?.message)), { once: true });
    });
    await event('loadeddata');
    const seeked = event('seeked');
    element.currentTime = 4;
    await seeked;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d')!;
    context.drawImage(element, element.videoWidth / 2, element.videoHeight / 2, 1, 1, 0, 0, 1, 1);
    return { duration: element.duration, width: element.videoWidth, pixel: [...context.getImageData(0, 0, 1, 1).data] };
  };
  const video = await page.evaluate(readVideo, bytes);
  // 19 frames at 4 per second.
  expect(video.duration).toBeCloseTo(19 / 4, 1);
  expect(video.width).toBe(960);

  // The simulated image's colour, not black: the frame at 4 s was really encoded. Always read in
  // Chromium: WebKit on Linux draws any video as empty in a canvas, one made by Chromium included.
  const chromium = await playwright.chromium.launch();
  const reader = await chromium.newPage();
  await reader.goto(page.url().split('?')[0]);
  const { pixel } = await reader.evaluate(readVideo, bytes);
  await chromium.close();
  expect(pixel[0]).toBeGreaterThan(80);
  expect(pixel[0]).toBeGreaterThan(pixel[2]);
});
