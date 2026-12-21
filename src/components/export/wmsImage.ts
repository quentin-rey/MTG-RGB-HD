import { WMS_URL_DIRECT } from '../dualMapViewerShared';

/** The source format of the RGB and VIS images: see `compactSources`. */
export const COMPACT_SOURCE_FORMAT = 'image/vnd.jpeg-png';
export const LOSSLESS_SOURCE_FORMAT = 'image/png';

export function buildWmsUrl(
  layer: string,
  style: string,
  bbox: string,
  width: number,
  height: number,
  isoTime: string,
  format: string = LOSSLESS_SOURCE_FORMAT,
  extraParams: Record<string, string> = {},
) {
  const extra = Object.entries(extraParams).map(([key, value]) => `&${key}=${encodeURIComponent(value)}`).join('');
  return `${WMS_URL_DIRECT}?service=WMS&request=GetMap&layers=${encodeURIComponent(layer)}&styles=${encodeURIComponent(style)}&format=${format}&transparent=true&version=1.1.1&srs=EPSG:3857&bbox=${bbox}&width=${width}&height=${height}&time=${encodeURIComponent(isoTime)}${extra}`;
}

/**
 * Loads a tile the export pipeline can actually read back. Every canvas step here — compositing,
 * the HD enhancement pass, `toBlob` — needs pixel access, which the browser only grants for
 * cross-origin images served with CORS headers.
 *
 * When the load fails, the same URL is retried *without* `crossOrigin`. If that succeeds, the
 * image is perfectly reachable and merely unreadable, i.e. the server dropped its CORS header —
 * a completely different problem from a network failure, and one the user can do nothing about.
 * Distinguishing the two is what lets the UI stop blaming the user's connection for an upstream
 * misconfiguration.
 */
export const WMS_CORS_BLOCKED = 'wms-cors-blocked';

function isReachableWithoutCors(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = new Image();
    probe.onload = () => resolve(true);
    probe.onerror = () => resolve(false);
    probe.src = url;
  });
}

/**
 * Backoff for a GetMap that failed to load. GeoServer answers `x-rate-limit-limit: 20` with
 * "Delay excess requests 1000ms", and a 73-frame animation asks for up to four layers per frame:
 * sustained long enough, one of those requests eventually comes back empty. Without a retry a
 * single such miss rejected the whole render and threw away every frame already produced — a 12h
 * sequence failed around frame 18 of 73, reproducibly.
 *
 * Jittered for the same reason the tile retries are (PR #81): identical delays across the four
 * layers of a frame just rebuild the burst that caused the failure.
 */
const IMAGE_RETRY_DELAYS_MS = [600, 1800, 4500];

const IMAGE_RETRY_JITTER = 0.4;

function loadImageOnce(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load: ${url}`));
    img.src = url;
  });
}

/** The slot exists in the request but not in the archive — see `WMS_TIME_UNAVAILABLE`. */
export const WMS_TIME_UNAVAILABLE = 'wms-time-unavailable';

/**
 * An `<img>` that fails tells you nothing about why. GeoServer in particular answers a request for
 * a timestamp it has no scan for with **HTTP 200** and a `ServiceExceptionReport` XML body, which
 * an image element can only report as a generic error — so a perfectly ordinary gap in the archive
 * was indistinguishable from the network being down.
 */
async function diagnoseImageFailure(url: string): Promise<'cors' | 'time' | 'network'> {
  try {
    const response = await fetch(url);
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('xml')) {
      const body = await response.text();
      if (body.includes('InvalidDimensionValue') || body.includes('ServiceException')) return 'time';
    }
    return 'network';
  } catch {
    // `fetch` refused where the image element got far enough to fire `onerror`: either the CORS
    // header is gone or the endpoint is unreachable. The no-CORS probe separates the two.
    return await isReachableWithoutCors(url) ? 'cors' : 'network';
  }
}

export async function loadImage(url: string): Promise<HTMLImageElement> {
  for (let attempt = 0; attempt <= IMAGE_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await loadImageOnce(url);
    } catch {
      const cause = await diagnoseImageFailure(url);
      // Neither of these clears up by asking again.
      if (cause === 'cors') throw new Error(WMS_CORS_BLOCKED);
      if (cause === 'time') throw new Error(WMS_TIME_UNAVAILABLE);
      if (attempt === IMAGE_RETRY_DELAYS_MS.length) break;
      const base = IMAGE_RETRY_DELAYS_MS[attempt];
      const spread = base * IMAGE_RETRY_JITTER;
      const delay = base + (Math.random() * 2 - 1) * spread;
      await new Promise((resolve) => window.setTimeout(resolve, Math.max(0, delay)));
    }
  }

  throw new Error(`Failed to load: ${url}`);
}
