import { expect, test } from '@playwright/test';

import { solidPng, viewLink } from './wms';

/**
 * The animation renders a few frames at a time, so they finish out of order (OPT-02 in the audit).
 * Each time gets its own grey here, answers come back after random delays, and one slot has no
 * scan: while it plays, the picture on screen must always be the one of the time on the label.
 */
const DAY = '2026-12-19';
const MISSING = `${DAY}T10:00:00.000Z`;
const greyFor = (iso: string) => {
  const date = new Date(iso);
  const step = (date.getUTCHours() * 60 + date.getUTCMinutes() - 9 * 60) / 10;
  return 30 + step * 10;
};

test('animation frames play in time order, whatever order they were rendered in', async ({ page }) => {
  test.setTimeout(60_000);
  const cache = new Map<string, Buffer>();
  await page.route(/^https:\/\/view\.eumetsat\.int\//, async (route) => {
    const url = new URL(route.request().url());
    const param = (name: string) => url.searchParams.get(name) ?? url.searchParams.get(name.toUpperCase());
    if (param('request') !== 'GetMap') return route.abort();
    const width = Number(param('width'));
    const height = Number(param('height'));
    const time = param('time') ?? '';
    // Map tiles answer at once; animation frames at random, so they finish out of order.
    if (width > 256) await new Promise((resolve) => setTimeout(resolve, Math.random() * 700));
    if (time === MISSING) {
      return route.fulfill({
        status: 200,
        contentType: 'application/vnd.ogc.se_xml',
        headers: { 'access-control-allow-origin': '*' },
        body: '<ServiceExceptionReport><ServiceException code="InvalidDimensionValue"/></ServiceExceptionReport>',
      }).catch(() => {});
    }
    const grey = greyFor(time);
    const key = `${width}x${height}:${grey}`;
    if (!cache.has(key)) cache.set(key, solidPng(width, height, [grey, grey, grey]));
    return route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: cache.get(key),
    }).catch(() => {});
  });
  await page.route(/^https:\/\/raw\.githubusercontent\.com\//, (route) => route.abort());

  await page.goto(viewLink({
    currentTime: `${DAY}T12:00`,
    activeLayers: { rgb: true, vis: false, ir: false },
    language: 'fr',
    playbackPreset: '3h',
    playbackFps: 12,
    mapOptions: { showBorders: false, showCities: false, showFranceDepartments: false },
  }));
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await page.getByRole('button', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: /^Lire l'animation/ }).click();
  await expect(page.getByLabel('Mettre en pause')).toBeVisible({ timeout: 30_000 });

  // Label and picture read in the same task, so they belong to the same render.
  const samples = await page.evaluate(async (day) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    const seen: Array<{ label: string; grey: number }> = [];
    for (let index = 0; index < 60; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 45));
      const image = document.querySelector<HTMLImageElement>('img[src^="blob:"].object-cover');
      const label = [...document.querySelectorAll('span.font-mono')]
        .map((element) => element.textContent?.trim() ?? '')
        .find((text) => text.startsWith(`${day} `));
      if (!image || !image.complete || !label) continue;
      context.drawImage(image, image.naturalWidth / 2, image.naturalHeight / 2, 1, 1, 0, 0, 1, 1);
      seen.push({ label: label.slice(11), grey: context.getImageData(0, 0, 1, 1).data[0] });
    }
    return seen;
  }, DAY);

  const greyByLabel = new Map<string, Set<number>>();
  samples.forEach(({ label, grey }) => {
    if (!greyByLabel.has(label)) greyByLabel.set(label, new Set());
    greyByLabel.get(label)!.add(grey);
  });
  const labels = [...greyByLabel.keys()].sort();
  expect(labels.length, JSON.stringify(samples)).toBeGreaterThan(5);
  expect(labels).not.toContain('10:00');
  // One picture per time, and later times are lighter: no frame landed in another's place.
  for (const label of labels) expect(greyByLabel.get(label)!.size, label).toBe(1);
  const greys = labels.map((label) => [...greyByLabel.get(label)!][0]);
  for (let index = 1; index < greys.length; index += 1) {
    expect(greys[index], `${labels[index - 1]} -> ${labels[index]}`).toBeGreaterThan(greys[index - 1]);
  }
  await expect(page.getByText(/1 créneau\(x\) sans image/)).toBeVisible();
});
