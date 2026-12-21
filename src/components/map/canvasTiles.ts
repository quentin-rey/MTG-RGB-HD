import L from 'leaflet';

import {
  WMS_URL_DIRECT,
} from '../dualMapViewerShared';

/**
 * A canvas layer that can say which WMS images its tile needs for a given time, so a time change
 * can fetch them ahead together with the base layer's.
 */
export type CanvasLayerWithUrls = L.GridLayer & {
  tileUrlsAt?: (map: L.Map, coords: L.Coords, isoTime: string) => string[];
};

export type CanvasTileWork = {
  /** Set once Leaflet has discarded the tile, so async work started for it can stop early. */
  __abandoned?: boolean;
  /** Cancellers for the WMS requests this tile still has in flight. */
  __cancelLoads?: Array<() => void>;
};

/** 1x1 transparent GIF — assigning it to an <img> src drops any request still pending on it. */
export const EMPTY_IMAGE_DATA_URL = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';

/** Each delay is multiplied by a random factor in [1 - x, 1 + x]. */
export const TILE_RETRY_JITTER = 0.4;

/**
 * A canvas tile's WMS request that fails is tried once more after this long (FCT-09 in the
 * audit). Once, not four times like an <img> tile: a canvas tile waits on all its requests, and
 * during an outage every tile on screen would hold the loading indicator for the whole sequence.
 */
const CANVAS_TILE_RETRY_DELAY_MS = 2500;

/** The EPSG:3857 box of a 256 px tile, as the canvas layers ask the WMS for it. */
export const tileBbox = (map: L.Map, coords: L.Coords) => {
  const nwPoint = L.point(coords.x * 256, coords.y * 256);
  const sePoint = nwPoint.add([256, 256]);
  const nw3857 = L.CRS.EPSG3857.project(map.unproject(nwPoint, coords.z));
  const se3857 = L.CRS.EPSG3857.project(map.unproject(sePoint, coords.z));
  return `${nw3857.x},${se3857.y},${se3857.x},${nw3857.y}`;
};

export const buildWmsTileUrl = (layer: string, style: string, bbox: string, isoTime: string) => {
  return `${WMS_URL_DIRECT}?service=WMS&request=GetMap&layers=${encodeURIComponent(layer)}&styles=${encodeURIComponent(style)}&format=image/png&transparent=true&version=1.1.1&srs=EPSG:3857&bbox=${bbox}&width=256&height=256&time=${encodeURIComponent(isoTime)}`;
};

/**
 * `loadImage` plus a way to call the request off. Needed by the two canvas GridLayers below:
 * their `createTile` kicks off WMS requests and a full 256x256 pixel pass, and zooming makes
 * Leaflet discard those tiles mid-flight (`GridLayer._abortLoading`) — a canvas tile has no
 * `complete` property, so *every* in-flight one is dropped. Nothing cancelled the work, so the
 * requests ran to completion and the pixels were computed for tiles that were already gone.
 * Assigning an empty image to `src` is how Leaflet's own `TileLayer._removeTile` drops a
 * pending request; the handlers are cleared first so the cancellation can't resolve or reject.
 */
const loadImageCancellable = (url: string) => {
  const image = new Image();
  image.crossOrigin = 'Anonymous';
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to load tile: ${url}`));
  });
  image.src = url;
  return {
    promise,
    cancel: () => {
      image.onload = null;
      image.onerror = null;
      image.src = EMPTY_IMAGE_DATA_URL;
    },
  };
};

/**
 * One WMS request of a canvas tile, tried again once if it fails (`CANVAS_TILE_RETRY_DELAY_MS`).
 * Only the failed request is replayed, not the tile's other ones. Each attempt, and the wait
 * between them, registers its canceller on the tile: a tile discarded meanwhile stops there and
 * never settles, like a cancelled `loadImageCancellable`.
 */
export const loadCanvasTileImage = (url: string, work: HTMLCanvasElement & CanvasTileWork): Promise<HTMLImageElement> => {
  const addCancel = (cancel: () => void) => {
    work.__cancelLoads = [...(work.__cancelLoads ?? []), cancel];
  };
  const first = loadImageCancellable(url);
  addCancel(first.cancel);
  return first.promise.catch((error: Error) => new Promise<HTMLImageElement>((resolve, reject) => {
    if (work.__abandoned) return;
    const jitter = 1 + (Math.random() * 2 - 1) * TILE_RETRY_JITTER;
    const timer = window.setTimeout(() => {
      if (work.__abandoned) return;
      const second = loadImageCancellable(url);
      addCancel(second.cancel);
      second.promise.then(resolve, () => reject(error));
    }, Math.round(CANVAS_TILE_RETRY_DELAY_MS * jitter));
    addCancel(() => window.clearTimeout(timer));
  }));
};

/**
 * Marks a discarded canvas tile so its in-flight work stops: cancels the requests it still has
 * outstanding, and flags the element so the `.then()` bails before the pixel pass. Bound to both
 * 'tileabort' (zoom dropping a stale level) and 'tileunload' (ordinary pruning). For a tile that
 * already finished, both are no-ops — the promise has resolved and there is nothing left to cut.
 */
export const markCanvasTileAbandoned = (event: any) => {
  const element = event?.tile as (HTMLCanvasElement & CanvasTileWork) | undefined;
  if (!element) return;
  element.__abandoned = true;
  element.__cancelLoads?.forEach((cancel) => cancel());
  element.__cancelLoads = [];
};
