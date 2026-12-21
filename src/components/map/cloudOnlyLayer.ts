import type { RefObject } from 'react';
import L from 'leaflet';

import {
  computeCloudOnlyIrRgba,
  LAYER_IR,
  LAYER_RGB,
  LAYER_VIS,
  type IrStyle,
} from '../dualMapViewerShared';
import {
  buildWmsTileUrl,
  type CanvasLayerWithUrls,
  type CanvasTileWork,
  loadCanvasTileImage,
  markCanvasTileAbandoned,
  tileBbox,
} from './canvasTiles';

export const createCloudOnlyIrLayer = (
  map2Instance: RefObject<L.Map | null>,
  hybridTileCacheRef: RefObject<Map<string, HTMLCanvasElement>>,
  hybridTileCacheOrderRef: RefObject<string[]>,
  isoTime: string,
  nextIrStyle: IrStyle,
  visMaskWeight: number,
  useRgbMaskInCloudDetection: boolean,
  nightFloor: number,
) => {
  const HYBRID_TILE_CACHE_LIMIT = 320;

  const touchCacheKey = (key: string) => {
    const idx = hybridTileCacheOrderRef.current.indexOf(key);
    if (idx >= 0) {
      hybridTileCacheOrderRef.current.splice(idx, 1);
    }
    hybridTileCacheOrderRef.current.push(key);
  };

  const setCachedTile = (key: string, canvas: HTMLCanvasElement) => {
    hybridTileCacheRef.current.set(key, canvas);
    touchCacheKey(key);

    while (hybridTileCacheOrderRef.current.length > HYBRID_TILE_CACHE_LIMIT) {
      const oldest = hybridTileCacheOrderRef.current.shift();
      if (!oldest) break;
      hybridTileCacheRef.current.delete(oldest);
    }
  };

  const layer = L.gridLayer({
    tileSize: 256,
    opacity: 1,
    zIndex: 330,
    className: 'ir-cloud-only-layer-tiles',
  } as any);
  layer.on('tileabort', markCanvasTileAbandoned);
  layer.on('tileunload', markCanvasTileAbandoned);

  const normalizedVisWeight = Math.max(0, Math.min(1, visMaskWeight));
  const useVisMask = normalizedVisWeight > 0.01;
  const useRgbMask = useRgbMaskInCloudDetection;
  (layer as CanvasLayerWithUrls).tileUrlsAt = (map, coords, time) => {
    const bbox = tileBbox(map, coords);
    return [
      useVisMask ? buildWmsTileUrl(LAYER_VIS, '', bbox, time) : null,
      useRgbMask ? buildWmsTileUrl(LAYER_RGB, '', bbox, time) : null,
      buildWmsTileUrl(LAYER_IR, nextIrStyle, bbox, time),
    ].filter((url): url is string => url !== null);
  };

  (layer as any).createTile = (coords: L.Coords, done: (error: Error | null, tile: HTMLCanvasElement) => void) => {
    const tile = document.createElement('canvas');
    tile.width = 256;
    tile.height = 256;

    // Rounded to 10 buckets instead of 100: the mask weight drifts continuously with solar
    // elevation while panning, so a finer cache key would mint a near-duplicate entry for
    // almost every pan tick and starve the LRU cache of real hits. A 0.1 step is visually
    // indistinguishable in this blend but cuts key churn ~10x.
    const normalizedNightFloor = Math.max(0, Math.min(1, nightFloor));
    const cacheWeightBucket = (Math.round(normalizedVisWeight * 10) / 10).toFixed(1);
    const cacheNightFloorBucket = (Math.round(normalizedNightFloor * 10) / 10).toFixed(1);
    const cacheKey = `${isoTime}|${nextIrStyle}|w${cacheWeightBucket}|n${cacheNightFloorBucket}|${coords.z}|${coords.x}|${coords.y}`;
    const cachedTile = hybridTileCacheRef.current.get(cacheKey);
    if (cachedTile) {
      const tileCtx = tile.getContext('2d')!;
      tileCtx.drawImage(cachedTile, 0, 0);
      touchCacheKey(cacheKey);
      // Leaflet's GridLayer._addTile calls createTile(coords, done) and only registers
      // this._tiles[key] *after* createTile returns. Calling done() synchronously here (i.e.
      // before this function returns) makes _tileReady() run while that bookkeeping doesn't
      // exist yet, so it silently bails out (`if (!this._tiles[key]) return;`) — the tile div
      // is still appended to the DOM, but never gets marked loaded/active or faded to visible,
      // so it stays invisible until something else (e.g. a zoom change) forces Leaflet to
      // rebuild its tile grid. Deferring done() by a microtask lets createTile return first, so
      // _addTile's registration always happens before _tileReady runs.
      Promise.resolve().then(() => done(null, tile));
      return tile;
    }

    const map = map2Instance.current;
    if (!map) {
      done(null, tile);
      return tile;
    }

    const bbox = tileBbox(map, coords);

    const visMaskUrl = buildWmsTileUrl(LAYER_VIS, '', bbox, isoTime);
    const rgbMaskUrl = buildWmsTileUrl(LAYER_RGB, '', bbox, isoTime);
    const irUrl = buildWmsTileUrl(LAYER_IR, nextIrStyle, bbox, isoTime);

    const work = tile as HTMLCanvasElement & CanvasTileWork;
    work.__cancelLoads = [];

    void Promise.all([
      useVisMask ? loadCanvasTileImage(visMaskUrl, work) : Promise.resolve(null),
      useRgbMask ? loadCanvasTileImage(rgbMaskUrl, work) : Promise.resolve(null),
      loadCanvasTileImage(irUrl, work),
    ])
      .then(([visMaskImage, rgbMaskImage, irImage]) => {
        // Leaflet dropped this tile while its requests were in flight (zoom/pan). Everything
        // below is pure waste for a tile that will never be shown.
        if (work.__abandoned) return;
        work.__cancelLoads = [];
        let visMaskData: Uint8ClampedArray | null = null;
        let rgbMaskData: Uint8ClampedArray | null = null;

        if (visMaskImage) {
          const visMaskCanvas = document.createElement('canvas');
          visMaskCanvas.width = 256;
          visMaskCanvas.height = 256;
          const visMaskCtx = visMaskCanvas.getContext('2d')!;
          visMaskCtx.drawImage(visMaskImage, 0, 0);
          visMaskData = visMaskCtx.getImageData(0, 0, 256, 256).data;
        }

        if (rgbMaskImage) {
          const rgbMaskCanvas = document.createElement('canvas');
          rgbMaskCanvas.width = 256;
          rgbMaskCanvas.height = 256;
          const rgbMaskCtx = rgbMaskCanvas.getContext('2d')!;
          rgbMaskCtx.drawImage(rgbMaskImage, 0, 0);
          rgbMaskData = rgbMaskCtx.getImageData(0, 0, 256, 256).data;
        }

        const irCanvas = document.createElement('canvas');
        irCanvas.width = 256;
        irCanvas.height = 256;
        const irCtx = irCanvas.getContext('2d')!;
        irCtx.drawImage(irImage, 0, 0);
        const irData = irCtx.getImageData(0, 0, 256, 256).data;

        const outCtx = tile.getContext('2d')!;
        const outImage = outCtx.createImageData(256, 256);
        outImage.data.set(computeCloudOnlyIrRgba(visMaskData, rgbMaskData, irData, { visMaskWeight: normalizedVisWeight, nightFloor: normalizedNightFloor }));
        outCtx.putImageData(outImage, 0, 0);

        const cacheCanvas = document.createElement('canvas');
        cacheCanvas.width = 256;
        cacheCanvas.height = 256;
        const cacheCtx = cacheCanvas.getContext('2d')!;
        cacheCtx.drawImage(tile, 0, 0);
        setCachedTile(cacheKey, cacheCanvas);

        done(null, tile);
      })
      .catch((error: Error) => {
        done(error, tile);
      });

    return tile;
  };

  return layer;
};
