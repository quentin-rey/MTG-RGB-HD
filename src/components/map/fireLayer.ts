import type { RefObject } from 'react';
import L from 'leaflet';

import {
  computeFireHotspotRgba,
  type FireHotspotThresholds,
  LAYER_FIRETEMP,
} from '../dualMapViewerShared';
import {
  buildWmsTileUrl,
  type CanvasLayerWithUrls,
  type CanvasTileWork,
  loadCanvasTileImage,
  markCanvasTileAbandoned,
  tileBbox,
} from './canvasTiles';

export const createFireHotspotLayer = (
  map2Instance: RefObject<L.Map | null>,
  fireHotspotTileCacheRef: RefObject<Map<string, HTMLCanvasElement>>,
  fireHotspotTileCacheOrderRef: RefObject<string[]>,
  isoTime: string,
  thresholds: FireHotspotThresholds,
) => {
  const FIRE_HOTSPOT_TILE_CACHE_LIMIT = 320;

  const touchCacheKey = (key: string) => {
    const idx = fireHotspotTileCacheOrderRef.current.indexOf(key);
    if (idx >= 0) {
      fireHotspotTileCacheOrderRef.current.splice(idx, 1);
    }
    fireHotspotTileCacheOrderRef.current.push(key);
  };

  const setCachedTile = (key: string, canvas: HTMLCanvasElement) => {
    fireHotspotTileCacheRef.current.set(key, canvas);
    touchCacheKey(key);

    while (fireHotspotTileCacheOrderRef.current.length > FIRE_HOTSPOT_TILE_CACHE_LIMIT) {
      const oldest = fireHotspotTileCacheOrderRef.current.shift();
      if (!oldest) break;
      fireHotspotTileCacheRef.current.delete(oldest);
    }
  };

  const layer = L.gridLayer({
    tileSize: 256,
    opacity: 1,
    zIndex: 340,
    className: 'fire-hotspot-layer-tiles',
  } as any);
  layer.on('tileabort', markCanvasTileAbandoned);
  layer.on('tileunload', markCanvasTileAbandoned);
  (layer as CanvasLayerWithUrls).tileUrlsAt = (map, coords, time) => [buildWmsTileUrl(LAYER_FIRETEMP, '', tileBbox(map, coords), time)];

  (layer as any).createTile = (coords: L.Coords, done: (error: Error | null, tile: HTMLCanvasElement) => void) => {
    const tile = document.createElement('canvas');
    tile.width = 256;
    tile.height = 256;

    const cacheKey = `${isoTime}|${thresholds.minRedBlueDiff}|${thresholds.minBrightness}|${coords.z}|${coords.x}|${coords.y}`;
    const cachedTile = fireHotspotTileCacheRef.current.get(cacheKey);
    if (cachedTile) {
      const tileCtx = tile.getContext('2d')!;
      tileCtx.drawImage(cachedTile, 0, 0);
      touchCacheKey(cacheKey);
      // See the identical comment in createCloudOnlyIrLayer (cloudOnlyLayer.ts): calling done() synchronously
      // here — before this function returns — runs into a Leaflet GridLayer bug where
      // _tileReady() fires before _addTile() has registered this._tiles[key], so it silently
      // bails out and the tile never fades to visible. This was the exact cause of "toggle the
      // fire layer off then on again and it stays blank until you zoom" — the first activation
      // always goes through the async network-fetch path below (done() fires naturally on a
      // later tick), but re-enabling hits already-cached tiles and took this synchronous path.
      Promise.resolve().then(() => done(null, tile));
      return tile;
    }

    const map = map2Instance.current;
    if (!map) {
      done(null, tile);
      return tile;
    }

    const bbox = tileBbox(map, coords);

    const fireUrl = buildWmsTileUrl(LAYER_FIRETEMP, '', bbox, isoTime);

    const work = tile as HTMLCanvasElement & CanvasTileWork;
    work.__cancelLoads = [];

    void loadCanvasTileImage(fireUrl, work)
      .then((fireImage) => {
        // Discarded mid-flight by a zoom/pan — skip the pixel pass entirely.
        if (work.__abandoned) return;
        work.__cancelLoads = [];
        const fireCanvas = document.createElement('canvas');
        fireCanvas.width = 256;
        fireCanvas.height = 256;
        const fireCtx = fireCanvas.getContext('2d')!;
        fireCtx.drawImage(fireImage, 0, 0);
        const fireData = fireCtx.getImageData(0, 0, 256, 256).data;

        const outCtx = tile.getContext('2d')!;
        const outImage = outCtx.createImageData(256, 256);
        outImage.data.set(computeFireHotspotRgba(fireData, thresholds));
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
