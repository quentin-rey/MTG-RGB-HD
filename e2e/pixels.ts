import type { Page } from '@playwright/test';

/**
 * The colour at the centre of a PNG, read in the page: decoding PNG in Node would need another
 * dependency. Averaged over a small square so one antialiased pixel cannot decide a test.
 */
export async function centerColor(page: Page, png: Buffer): Promise<number[]> {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const size = 8;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, bitmap.width / 2 - size / 2, bitmap.height / 2 - size / 2, size, size, 0, 0, size, size);
    const data = context.getImageData(0, 0, size, size).data;
    const sums = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      sums[0] += data[i];
      sums[1] += data[i + 1];
      sums[2] += data[i + 2];
    }
    return sums.map((sum) => Math.round(sum / (size * size)));
  }, png.toString('base64'));
}

export function maxChannelGap(a: number[], b: number[]): number {
  return Math.max(...a.map((value, channel) => Math.abs(value - b[channel])));
}
