import { crc32, deflateSync } from 'node:zlib';
import type { BrowserContext, Page } from '@playwright/test';

/**
 * The longest side of the export window's previews. They load in the background once it opens:
 * a wider request is a real export or an animation frame, a narrower one a preview or a map tile.
 */
export const PREVIEW_SIZE = 360;

/** The colour of every simulated satellite image. `saturate(160%)` turns it into (135, 87, 39). */
export const STUB_COLOR: [number, number, number] = [120, 90, 60];

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/** A solid RGB PNG, written by hand so the tests need no image library. */
export function solidPng(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits per channel, truecolour, no interlace
  const row = Buffer.alloc(1 + width * 3); // filter byte 0, then the pixels
  for (let x = 0; x < width; x += 1) row.set([r, g, b], 1 + x * 3);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Answers every EUMETSAT request, so the tests depend neither on the network nor on its quota.
 * Images come back at the exact size asked for: the export draws what it receives without
 * resizing it. Everything else (the freshness probe, the border files) is refused, which the app
 * must survive anyway.
 */
/** `sld` is the style sent with the request (`SLD_BODY`), empty without one. */
export type ImageRequest = { layer: string; format: string; width: number; time: string; sld: string };

export async function stubImagery(target: BrowserContext | Page): Promise<{
  imageRequests: () => number;
  /** Every GetMap so far. The body is a PNG whatever format was asked for: check the format here. */
  requests: () => ImageRequest[];
}> {
  const cache = new Map<string, Buffer>();
  const requests: ImageRequest[] = [];
  await target.route(/^https:\/\/view\.eumetsat\.int\//, async (route) => {
    const url = new URL(route.request().url());
    const param = (name: string) => url.searchParams.get(name) ?? url.searchParams.get(name.toUpperCase());
    if (param('request') !== 'GetMap') {
      await route.abort();
      return;
    }
    const width = Number(param('width'));
    requests.push({
      layer: param('layers') ?? '', format: param('format') ?? '', width, time: param('time') ?? '', sld: param('sld_body') ?? '',
    });
    const height = Number(param('height'));
    const key = `${width}x${height}`;
    if (!cache.has(key)) cache.set(key, solidPng(width, height, STUB_COLOR));
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: cache.get(key),
    });
  });
  await target.route(/^https:\/\/raw\.githubusercontent\.com\//, (route) => route.abort());
  return { imageRequests: () => requests.length, requests: () => [...requests] };
}

/** A `?view=` link, built the way the app's own share button builds it. */
export function viewLink(snapshot: Record<string, unknown>): string {
  return `?view=${Buffer.from(JSON.stringify(snapshot)).toString('base64url')}`;
}
