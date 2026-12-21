import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

import {
  type ActiveLayers,
  type BaseProduct,
  BORDERS_DATA_URL,
  CITIES_DATA_URL,
  computeLayerBlendState,
  decodeLineDataset,
  DEFAULT_FRANCE_BOUNDS,
  DEFAULT_MAP_CENTER,
  type FireHotspotThresholds,
  DEPARTMENTS_DATA_URL,
  getSolarElevation,
  IGN_ATTRIBUTION,
  getDrawnBaseProduct,
  getFogStandInReason,
  getDrawnOverlays,
  NATURAL_EARTH_ATTRIBUTION,
  isOverlayAvailableAt,
  OVERLAY_IDS,
  type OverlayId,
  type OverlayOpacity,
  type OverlayBlendSettings,
  getOverlayWmsParams,
  type City,
  type IrStyle,
  type MapViewState,
  type MapOptions,
} from './dualMapViewerShared';
import { type CanvasLayerWithUrls, EMPTY_IMAGE_DATA_URL, TILE_RETRY_JITTER } from './map/canvasTiles';
import { renderCityLabelsOnMap, selectVisibleCities } from './map/cityLabels';
import { createCloudOnlyIrLayer } from './map/cloudOnlyLayer';
import { createFireHotspotLayer } from './map/fireLayer';
import {
  createIrFallbackBaseLayer,
  createIrOverlayLayer,
  createOverlayLayer,
  createSecondaryBaseLayer,
  createVisOverlayLayer,
} from './map/wmsLayers';

/**
 * Backoff between attempts to reload a tile whose request failed, spread by TILE_RETRY_JITTER so a
 * batch of tiles refused together doesn't retry in lockstep. Four tries then give up: long enough
 * to ride out a rate-limit refusal or a brief network drop, bounded so a slot the server genuinely
 * has no image for can't turn into an endless request loop.
 */
const TILE_RETRY_DELAYS_MS = [800, 2500, 6000, 15000];

/**
 * Retries are dispatched a few at a time rather than all at once. A whole screen of tiles is
 * routinely refused together — that is what a concurrency limit does — and replaying them
 * simultaneously just reproduces the burst that caused the refusals, so every attempt fails and
 * the hole becomes permanent. Measured against a server refusing anything past 20 requests in
 * flight: retrying in lockstep left 30 tiles blank for good, trickling them left 0.
 */
const MAX_CONCURRENT_TILE_RETRIES = 4;
const TILE_RETRY_SPACING_MS = 150;

/**
 * A tile counts as failed once its first retry has failed too: a single refusal is routine under
 * the rate limit, a second one means the imagery is not coming (UX-01 in the audit).
 */
const TILE_FAILED_AFTER_ERRORS = 2;

/**
 * The loading indicator's last-resort watchdog: it closes the indicator after this long without
 * any tile starting or ending. It used to run from the start of the cycle, and closed the
 * indicator with tiles still arriving under the rate limit (UX-02 in the audit).
 */
const LOADING_STUCK_TIMEOUT_MS = 12000;

/**
 * How long a time change waits for the new imagery to be cached before switching anyway. A
 * warm-up costs as long as the reload it replaces, so this has to sit well past a normal load;
 * it is a deadlock guard, not a pacing knob. Changing the time again cancels the wait outright.
 */
const TIME_PREWARM_TIMEOUT_MS = 25000;

/** Per-tile retry counter, carried on the <img> element Leaflet hands back with 'tileerror'. */
type RetriableTile = HTMLImageElement & { __tileRetryCount?: number };

type UseDualMapLeafletArgs = {
  currentTime: string;
  /** The layers drawn: `NO_LAYERS` under any product but the composite (getRenderedLayers). */
  activeLayers: ActiveLayers;
  baseProduct: BaseProduct;
  /** Overlays switched on. Each is drawn from the time on screen that has an image for it. */
  overlays: readonly OverlayId[];
  /** Each overlay's opacity, the value the export draws it with too (rule 1). */
  overlayOpacity: OverlayOpacity;
  /** How each overlay is laid over the imagery, as the export does it (rule 1). */
  overlayBlend: OverlayBlendSettings;
  /** Rain classes starting below this rate (mm/h) are not drawn: see `buildRainSld`. */
  rainMinimum: number;
  fireHotspotEnabled: boolean;
  fireHotspotMinBrightness: number;
  fireHotspotMinRedBlueDiff: number;
  fireHotspotOpacity: number;
  irStyle: IrStyle;
  rgbHdOpacity: number;
  sandwichOpacity: number;
  autoReduceVisAtNight: boolean;
  mapOptions: MapOptions;
  initialMapView: MapViewState | null;
  onMapViewChange: (mapView: MapViewState) => void;
};

export function useDualMapLeaflet(args: UseDualMapLeafletArgs) {
  const {
    currentTime,
    activeLayers,
    baseProduct,
    overlays,
    overlayOpacity,
    overlayBlend,
    rainMinimum,
    fireHotspotEnabled,
    fireHotspotMinBrightness,
    fireHotspotMinRedBlueDiff,
    fireHotspotOpacity,
    irStyle,
    rgbHdOpacity,
    sandwichOpacity,
    autoReduceVisAtNight,
    mapOptions,
    initialMapView,
    onMapViewChange,
  } = args;

  const map2Ref = useRef<HTMLDivElement>(null);
  const map2Instance = useRef<L.Map | null>(null);
  const secondaryBaseLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const irFallbackBaseLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const visOverlayLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const irOverlayLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const irCloudOnlyLayerRef = useRef<L.GridLayer | null>(null);
  const fireHotspotLayerRef = useRef<L.GridLayer | null>(null);
  const overlayLayersRef = useRef<Map<OverlayId, L.TileLayer.WMS>>(new Map());
  const fireHotspotTileCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const fireHotspotTileCacheOrderRef = useRef<string[]>([]);
  const fireHotspotThresholdDebounceRef = useRef<number | null>(null);
  const map2BordersRef = useRef<L.GeoJSON | null>(null);
  const map2DepartmentsRef = useRef<L.GeoJSON | null>(null);
  const map2CitiesRef = useRef<L.LayerGroup | null>(null);
  const cityFeaturesRef = useRef<City[] | null>(null);
  // Each overlay's data, requested the first time the overlay is switched on and kept afterwards.
  // Promises rather than values so an export started right after enabling one waits for it.
  const cityLoadPromiseRef = useRef<Promise<void> | null>(null);
  const bordersDataRef = useRef<Promise<GeoJSON.GeoJsonObject | null> | null>(null);
  const departmentsDataRef = useRef<Promise<GeoJSON.GeoJsonObject | null> | null>(null);
  const overlayFadeInTimeoutRef = useRef<number | null>(null);
  const overlayFadeOutTimeoutRef = useRef<number | null>(null);
  // Per-layer tile-loading bookkeeping, one entry per live bindLayerLoading() binding. The
  // "how many tiles are still in flight" and "how many layers are still loading" numbers that
  // gate the loading indicator are *derived* from these (countPendingTiles/countLoadingLayers)
  // rather than kept as standalone +1/-1 counters. Both used to be counters, and both leaked the
  // same way (issue #49): any tile or layer whose end-event Leaflet never emits left the counter
  // permanently above zero, wedging the modal open with no way back down. Deriving them means a
  // missed event can only ever cost one stale entry, and clearing/removing an entry always fully
  // reconciles the total.
  //
  // `loadedKeys` and `failedKeys` record how the tiles on screen ended, for the "imagery
  // unavailable" banner. Same principle: a tile leaves them when Leaflet unloads it, and the whole
  // entry goes with its layer.
  type LayerLoadState = { pendingKeys: Set<string>; isLoading: boolean; loadedKeys: Set<string>; failedKeys: Set<string> };
  const layerLoadStatesRef = useRef<Set<LayerLoadState>>(new Set());

  // Shared across every layer, deliberately: the point of the queue is to cap how many replayed
  // tiles are in flight *in total*, and a per-layer budget would multiply by the number of layers.
  // Read by the layer-building effect, which must know the time it is building for without
  // re-running whenever it changes — rebuilding every layer is exactly what a time change must
  // stop doing (issue #79).
  const currentTimeRef = useRef(currentTime);
  // Latest-ref, written during render so that effects of the same pass already see the new time.
  // oxlint-disable-next-line react/refs
  currentTimeRef.current = currentTime;
  // The time the map shows. It trails `currentTime` while the new imagery is prewarmed (the time
  // effect below), and everything drawn follows it: the canvas layers, and the solar elevation that
  // decides the blend. They used to follow `currentTime` and switched seconds before the base
  // layer, fires of the new time over the previous frame (FCT-05 in the audit).
  const [displayedTime, setDisplayedTime] = useState(currentTime);

  const tileRetryQueueRef = useRef<Array<{ element: RetriableTile; url: string }>>([]);
  const tileRetryInFlightRef = useRef(0);
  const tileRetryPumpRef = useRef<number | null>(null);
  const startedTilesRef = useRef(0);
  const completedTilesRef = useRef(0);
  const mapIsLoadingRef = useRef(false);
  const loadingIdleTimeoutRef = useRef<number | null>(null);
  const loadingNoStartTimeoutRef = useRef<number | null>(null);
  const loadingStuckTimeoutRef = useRef<number | null>(null);
  const loadingCycleRef = useRef(0);
  const hybridTileCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const hybridTileCacheOrderRef = useRef<string[]>([]);
  // Deliberately NOT kept in sync with the `initialMapView` prop via an effect: React's
  // useRef initial value is only honored on the very first render, so this permanently freezes
  // the shared-link/remembered position at mount time, which is exactly the "initial" semantics
  // the name promises. A prior version resynced it on every change via `useEffect(() => {
  // initialMapViewRef.current = initialMapView }, [initialMapView])` — but `initialMapView` is
  // recomputed as a brand-new object on every DualMapViewer render (sharedSnapshot?.mapView is
  // read unconditionally for the whole session), so that effect kept re-arming this ref with the
  // originally-shared coordinates. It's only consulted once, by the mount effect below (guarded
  // to run once per mount), so in normal operation this was inert — but any future code path that
  // re-triggers that guarded effect (map instances becoming null again) would silently snap the
  // map back to the shared position instead of wherever the user had panned to.
  const initialMapViewRef = useRef<MapViewState | null>(initialMapView);
  const onMapViewChangeRef = useRef(onMapViewChange);

  const [mapsReady, setMapsReady] = useState(false);
  const [isMapLoading, setIsMapLoading] = useState(true);
  const [loadingTileCount, setLoadingTileCount] = useState(0);
  const [isImageryUnavailable, setIsImageryUnavailable] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [viewportCenter, setViewportCenter] = useState<{ lat: number; lng: number }>({
    lat: DEFAULT_MAP_CENTER[0],
    lng: DEFAULT_MAP_CENTER[1],
  });
  // Debounced copy of the fire hotspot thresholds: dragging those sliders fires onChange on every
  // intermediate value, and each one would otherwise tear down and re-fetch the whole hotspot
  // tile layer. Debouncing means the layer only rebuilds once the slider settles, instead of on
  // every tick — the previous version rebuilt (and re-triggered the shared tile-loading indicator)
  // dozens of times per drag, which read as "the whole map is recalculating".
  const [debouncedFireHotspotThresholds, setDebouncedFireHotspotThresholds] = useState<FireHotspotThresholds>({
    minRedBlueDiff: fireHotspotMinRedBlueDiff,
    minBrightness: fireHotspotMinBrightness,
  });

  useEffect(() => {
    if (fireHotspotThresholdDebounceRef.current !== null) {
      window.clearTimeout(fireHotspotThresholdDebounceRef.current);
    }
    fireHotspotThresholdDebounceRef.current = window.setTimeout(() => {
      setDebouncedFireHotspotThresholds({ minRedBlueDiff: fireHotspotMinRedBlueDiff, minBrightness: fireHotspotMinBrightness });
      fireHotspotThresholdDebounceRef.current = null;
    }, 400);

    return () => {
      if (fireHotspotThresholdDebounceRef.current !== null) {
        window.clearTimeout(fireHotspotThresholdDebounceRef.current);
        fireHotspotThresholdDebounceRef.current = null;
      }
    };
  }, [fireHotspotMinRedBlueDiff, fireHotspotMinBrightness]);

  const solarElevation = getSolarElevation(new Date(displayedTime + 'Z'), viewportCenter.lat, viewportCenter.lng);
  // Fog stays selected by day and in its daily gap, while GeoColour is drawn: decided from the
  // time on screen, like the night fallback.
  const drawnBaseProduct = getDrawnBaseProduct(baseProduct, displayedTime, solarElevation);
  const fogStandInReason = baseProduct === 'fog' ? getFogStandInReason(displayedTime, solarElevation) : null;
  const {
    isHybridMode,
    isRgbIrMode,
    isVisIrMode,
    nightFallbackBase,
    baseLayer,
    isCloudOnlyIrMode,
    effectiveCloudOnlyIrOpacity,
    cloudOnlyIrVisMaskWeight,
    cloudOnlyIrNightFloor,
    isVisOverlayEnabled,
    isIrOverlayEnabled,
    currentVisOverlayOpacity,
    effectiveHybridVisOpacity,
    effectiveHybridIrOpacity,
    effectiveSandwichOpacity,
    isRgbVisOnlyMode,
    rgbVisOnlyNightBrightness,
  } = computeLayerBlendState({
    activeLayers,
    rgbHdOpacity,
    sandwichOpacity,
    autoReduceVisAtNight,
    solarElevation,
    baseProduct: drawnBaseProduct,
  });
  const borderStrokeOpacity = Math.max(0, Math.min(1, mapOptions.bordersOpacity));
  const departmentsStrokeOpacity = Math.max(0, Math.min(1, mapOptions.franceDepartmentsOpacity));

  useEffect(() => {
    onMapViewChangeRef.current = onMapViewChange;
  }, [onMapViewChange]);

  const getVisibleCities = (bounds: L.LatLngBounds, zoom: number): City[] => (
    selectVisibleCities(cityFeaturesRef.current, mapOptions.cityDensity, bounds, zoom)
  );

  // An overlay with no image at `time` is never asked for it: the overlay effect below removes it
  // in the same commit, but the time switch runs first.
  const overlayLayersAt = (time: string) => [...overlayLayersRef.current]
    .filter(([id]) => isOverlayAvailableAt(id, time))
    .map(([, layer]) => layer);

  const countPendingTiles = () => {
    let total = 0;
    layerLoadStatesRef.current.forEach((state) => {
      total += state.pendingKeys.size;
    });
    return total;
  };

  const countLoadingLayers = () => {
    let total = 0;
    layerLoadStatesRef.current.forEach((state) => {
      if (state.isLoading) total += 1;
    });
    return total;
  };

  /** At least half the tiles that ended on screen failed: the map is mostly holes, or black. */
  const updateImageryAvailability = () => {
    let loaded = 0;
    let failed = 0;
    layerLoadStatesRef.current.forEach((state) => {
      loaded += state.loadedKeys.size;
      failed += state.failedKeys.size;
    });
    setIsImageryUnavailable(failed > 0 && failed >= loaded);
  };

  /** (Re)starts the watchdog: it fires only after LOADING_STUCK_TIMEOUT_MS without progress. */
  const armLoadingWatchdog = () => {
    if (loadingStuckTimeoutRef.current !== null) window.clearTimeout(loadingStuckTimeoutRef.current);
    const cycleId = loadingCycleRef.current;
    loadingStuckTimeoutRef.current = window.setTimeout(() => {
      if (loadingCycleRef.current !== cycleId) return;
      setLoadingProgress(100);
      setLoadingTileCount(0);
      setIsMapLoading(false);
      loadingStuckTimeoutRef.current = null;
    }, LOADING_STUCK_TIMEOUT_MS);
  };

  /** Progress pushes back a watchdog already running. It never arms one: see docs/carte-leaflet.md. */
  const extendLoadingWatchdog = () => {
    if (loadingStuckTimeoutRef.current !== null) armLoadingWatchdog();
  };

  const beginLoadingCycle = () => {
    loadingCycleRef.current += 1;
    layerLoadStatesRef.current.forEach((state) => {
      state.pendingKeys.clear();
      state.isLoading = false;
    });
    startedTilesRef.current = 0;
    completedTilesRef.current = 0;
    mapIsLoadingRef.current = false;
    setLoadingTileCount(0);
    setLoadingProgress(0);
    setIsMapLoading(true);

    if (loadingIdleTimeoutRef.current !== null) {
      window.clearTimeout(loadingIdleTimeoutRef.current);
      loadingIdleTimeoutRef.current = null;
    }
    if (loadingNoStartTimeoutRef.current !== null) {
      window.clearTimeout(loadingNoStartTimeoutRef.current);
      loadingNoStartTimeoutRef.current = null;
    }
    if (loadingStuckTimeoutRef.current !== null) {
      window.clearTimeout(loadingStuckTimeoutRef.current);
      loadingStuckTimeoutRef.current = null;
    }

    const cycleId = loadingCycleRef.current;
    loadingNoStartTimeoutRef.current = window.setTimeout(() => {
      if (loadingCycleRef.current !== cycleId) return;
      if (startedTilesRef.current === 0 && countLoadingLayers() === 0 && !mapIsLoadingRef.current) {
        setLoadingProgress(100);
        setLoadingTileCount(0);
        setIsMapLoading(false);
      }
      loadingNoStartTimeoutRef.current = null;
    }, 900);

    // Safety net for the opposite case: tiles that DID start but whose `tileload`/`tileerror`
    // counterpart never fires (e.g. Leaflet drops a tile mid-request when a rapid time change —
    // slider scrubbing — redraws the layer before the previous request resolves), which would
    // otherwise leave tiles counted as pending and the modal open forever. Generous timeout
    // so it never masks a genuinely slow WMS response; only kicks in for a cycle that's truly
    // wedged. Every tile that starts or ends pushes it back (extendLoadingWatchdog).
    armLoadingWatchdog();
  };

  const maybeFinishLoading = () => {
    if (countPendingTiles() !== 0) return;
    if (countLoadingLayers() !== 0) return;
    if (mapIsLoadingRef.current) return;

    if (loadingIdleTimeoutRef.current !== null) {
      window.clearTimeout(loadingIdleTimeoutRef.current);
    }
    loadingIdleTimeoutRef.current = window.setTimeout(() => {
      setLoadingProgress(100);
      setIsMapLoading(false);
      loadingIdleTimeoutRef.current = null;
      if (loadingStuckTimeoutRef.current !== null) {
        window.clearTimeout(loadingStuckTimeoutRef.current);
        loadingStuckTimeoutRef.current = null;
      }
    }, 180);
  };

  /**
   * Drains the retry queue a few tiles at a time. Dispatching one per tick (rather than filling
   * the budget instantly) keeps replayed tiles interleaved with the fresh ones Leaflet is still
   * requesting, instead of stacking a second burst on top of the first.
   */
  const pumpTileRetries = () => {
    if (tileRetryPumpRef.current !== null) return;
    if (tileRetryQueueRef.current.length === 0) return;

    tileRetryPumpRef.current = window.setTimeout(() => {
      tileRetryPumpRef.current = null;

      while (
        tileRetryInFlightRef.current < MAX_CONCURRENT_TILE_RETRIES &&
        tileRetryQueueRef.current.length > 0
      ) {
        const next = tileRetryQueueRef.current.shift();
        if (!next) break;
        // Pruned while it waited its turn: Leaflet detaches the element, so reloading it would
        // fetch imagery nothing is going to show.
        if (!next.element.isConnected) continue;

        tileRetryInFlightRef.current += 1;
        const release = () => {
          next.element.removeEventListener('load', release);
          next.element.removeEventListener('error', release);
          tileRetryInFlightRef.current -= 1;
          pumpTileRetries();
        };
        // Alongside Leaflet's own onload/onerror properties, which stay bound and still carry the
        // tile through _tileReady — these listeners only free the slot.
        next.element.addEventListener('load', release);
        next.element.addEventListener('error', release);
        next.element.src = next.url;
        break;
      }

      pumpTileRetries();
    }, TILE_RETRY_SPACING_MS);
  };

  const bindLayerLoading = (layer: L.Layer | null) => {
    if (!layer) return () => undefined;
    const anyLayer = layer as any;
    if (typeof anyLayer.on !== 'function' || typeof anyLayer.off !== 'function') return () => undefined;

    // Tiles that started ('tileloadstart') but haven't resolved yet, keyed by coordinate and
    // scoped to this one layer instance (a fresh Set per bindLayerLoading call, since two layers
    // can legitimately be loading the same x/y/z tile at once).
    //
    // A tile that starts loading has FOUR possible ends in Leaflet, and every one of them must be
    // accounted for or the pending-tile count never returns to 0 and the "Chargement des tuiles" modal
    // stays up forever (issue #49):
    //   - 'tileload'  — it loaded;
    //   - 'tileerror' — it failed;
    //   - 'tileunload' — it was removed while still in flight (GridLayer._removeTile);
    //   - 'tileabort' — Leaflet's zoom handler called GridLayer._abortLoading(), which drops every
    //     in-flight tile from a now-stale zoom level. This is the one that made zooming break:
    //     _abortLoading deletes the tile from `_tiles` *directly* rather than through
    //     _removeTile (so NO 'tileunload') and overwrites the img's onload/onerror with
    //     falseFn (so NO 'tileload'/'tileerror' either). 'tileabort' is the only signal these
    //     tiles ever emit. Measured on a 20-gesture zoom burst: 204 starts, 49 loads and
    //     155 aborts — those 155 were exactly the count the modal stayed wedged on.
    const state: LayerLoadState = {
      pendingKeys: new Set<string>(),
      isLoading: false,
      loadedKeys: new Set<string>(),
      failedKeys: new Set<string>(),
    };
    layerLoadStatesRef.current.add(state);
    const { pendingKeys, loadedKeys, failedKeys } = state;
    const tileKey = (coords: { x: number; y: number; z: number }) => `${coords.x}:${coords.y}:${coords.z}`;

    const onLoading = () => {
      if (loadingNoStartTimeoutRef.current !== null) {
        window.clearTimeout(loadingNoStartTimeoutRef.current);
        loadingNoStartTimeoutRef.current = null;
      }
      if (loadingIdleTimeoutRef.current !== null) {
        window.clearTimeout(loadingIdleTimeoutRef.current);
        loadingIdleTimeoutRef.current = null;
      }

      state.isLoading = true;
      setIsMapLoading(true);
    };

    const onLoad = () => {
      state.isLoading = false;
      maybeFinishLoading();
    };

    const onStart = (e: any) => {
      if (loadingNoStartTimeoutRef.current !== null) {
        window.clearTimeout(loadingNoStartTimeoutRef.current);
        loadingNoStartTimeoutRef.current = null;
      }
      if (loadingIdleTimeoutRef.current !== null) {
        window.clearTimeout(loadingIdleTimeoutRef.current);
        loadingIdleTimeoutRef.current = null;
      }
      if (e?.coords) {
        // Same coordinate starting again while still pending counts as one outstanding tile,
        // not two — there is only ever one resolution event coming for it.
        const key = tileKey(e.coords);
        if (pendingKeys.has(key)) return;
        pendingKeys.add(key);
      }
      state.isLoading = true;
      startedTilesRef.current += 1;
      extendLoadingWatchdog();
      setLoadingTileCount(countPendingTiles());
      if (startedTilesRef.current > 0) {
        const progress = Math.max(0, Math.min(99, Math.round((completedTilesRef.current / startedTilesRef.current) * 100)));
        setLoadingProgress(progress);
      }
      setIsMapLoading(true);
    };

    const resolveTile = (e: any) => {
      // Only the first of the four end-events to name this tile counts. A tile that already
      // loaded and is later unloaded during normal cache housekeeping is no longer in the set,
      // so this is a no-op for it rather than a double decrement.
      if (e?.coords) {
        const key = tileKey(e.coords);
        if (!pendingKeys.delete(key)) return false;
      }
      completedTilesRef.current += 1;
      extendLoadingWatchdog();
      // Leaflet only emits the layer-level 'load' from _tileReady, which aborted tiles never
      // reach — so a layer whose last in-flight tiles were all aborted would stay "loading"
      // forever even with zero pending tiles. Nothing is outstanding here, so settle it now and
      // let a later 'loading'/'tileloadstart' flip it back on.
      if (pendingKeys.size === 0) state.isLoading = false;
      setLoadingTileCount(countPendingTiles());

      if (startedTilesRef.current > 0) {
        const progress = Math.max(
          0,
          Math.min(100, Math.round((completedTilesRef.current / startedTilesRef.current) * 100)),
        );
        setLoadingProgress(progress);
      }

      maybeFinishLoading();
      return true;
    };

    // How each tile ended, retries included: a retry that loads fires 'tileload' again.
    const recordLoaded = (e: any) => {
      if (!e?.coords) return;
      const key = tileKey(e.coords);
      failedKeys.delete(key);
      loadedKeys.add(key);
      updateImageryAvailability();
    };
    const forgetTile = (e: any) => {
      if (!e?.coords) return;
      const key = tileKey(e.coords);
      if (loadedKeys.delete(key) || failedKeys.delete(key)) updateImageryAvailability();
    };
    const recordFailure = (e: any) => {
      if (!e?.coords) return;
      const element = e.tile as RetriableTile | undefined;
      // A canvas tile retries inside its layer (`loadCanvasTileImage`) before reporting an error,
      // so its first error is its last.
      const errors = element instanceof HTMLImageElement ? (element.__tileRetryCount ?? 0) + 1 : TILE_FAILED_AFTER_ERRORS;
      if (errors < TILE_FAILED_AFTER_ERRORS) return;
      const key = tileKey(e.coords);
      loadedKeys.delete(key);
      failedKeys.add(key);
      updateImageryAvailability();
    };

    // A tile whose request failed is left blank by Leaflet and never retried: it stays a hole in
    // the imagery until something rebuilds the whole grid, which is why zooming out and back in
    // repairs it by hand (issue #79). view.eumetsat.int rate-limits WMS
    // (`x-rate-limit-limit: 20`, action "Delay excess requests 1000ms"), so the occasional refused
    // tile is expected rather than exceptional, and a whole screenful can be refused at once.
    //
    // Only <img> tiles are retried here. The canvas layers build their pixels from several WMS
    // requests at once and report failure through done(error, tile); replaying that here would
    // re-run the whole composite. They retry each failed request once themselves, before
    // reporting (`loadCanvasTileImage`).
    const retryTimers = new Set<number>();
    const retryFailedTile = (e: any) => {
      const element = e?.tile as RetriableTile | undefined;
      if (!element || typeof element.src !== 'string' || element.src === '') return;
      const attempt = element.__tileRetryCount ?? 0;
      if (attempt >= TILE_RETRY_DELAYS_MS.length) return;
      element.__tileRetryCount = attempt + 1;

      const url = element.src;
      const jitter = 1 + (Math.random() * 2 - 1) * TILE_RETRY_JITTER;
      const delay = Math.round(TILE_RETRY_DELAYS_MS[attempt] * jitter);
      const timer = window.setTimeout(() => {
        retryTimers.delete(timer);
        if (!element.isConnected) return;
        // Queued rather than reloaded on the spot: see pumpTileRetries. Leaflet leaves its own
        // onload/onerror bound, so a successful retry still reaches _tileReady and gets the tile
        // marked loaded and faded in.
        tileRetryQueueRef.current.push({ element, url });
        pumpTileRetries();
      }, delay);
      retryTimers.add(timer);
    };

    anyLayer.on('loading', onLoading);
    anyLayer.on('load', onLoad);
    anyLayer.on('tileloadstart', onStart);
    anyLayer.on('tileload', resolveTile);
    anyLayer.on('tileerror', resolveTile);
    // Before retryFailedTile, which counts the attempt on the element.
    anyLayer.on('tileerror', recordFailure);
    anyLayer.on('tileerror', retryFailedTile);
    anyLayer.on('tileunload', resolveTile);
    anyLayer.on('tileabort', resolveTile);
    anyLayer.on('tileload', recordLoaded);
    anyLayer.on('tileunload', forgetTile);

    return () => {
      anyLayer.off('loading', onLoading);
      anyLayer.off('load', onLoad);
      anyLayer.off('tileloadstart', onStart);
      anyLayer.off('tileload', resolveTile);
      anyLayer.off('tileerror', resolveTile);
      anyLayer.off('tileerror', recordFailure);
      anyLayer.off('tileerror', retryFailedTile);
      anyLayer.off('tileunload', resolveTile);
      anyLayer.off('tileabort', resolveTile);
      anyLayer.off('tileload', recordLoaded);
      anyLayer.off('tileunload', forgetTile);

      retryTimers.forEach((timer) => window.clearTimeout(timer));
      retryTimers.clear();

      // This layer instance is going away (recreated by an effect, or the map torn down):
      // whatever it still had in flight will never resolve, so drop its bookkeeping entirely
      // instead of leaving it counted as pending forever.
      layerLoadStatesRef.current.delete(state);
      setLoadingTileCount(countPendingTiles());
      updateImageryAvailability();
      maybeFinishLoading();
    };
  };

  useEffect(() => {
    if (!map2Ref.current) return;
    if (map2Instance.current) return;

    // Reduced motion (A11Y-11): zoom jumps instead of scaling, tiles appear without a fade and a
    // pan stops where the finger lifts.
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const map2 = L.map(map2Ref.current, {
      center: DEFAULT_MAP_CENTER,
      zoom: 6,
      zoomControl: false,
      attributionControl: false,
      ...(reduceMotion ? { zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false } : {}),
    });

    const rememberedMapView = initialMapViewRef.current;
    if (rememberedMapView) {
      const nextZoom = Math.max(3, Math.min(11, Math.round(rememberedMapView.zoom)));
      const nextLat = Math.max(-85, Math.min(85, rememberedMapView.lat));
      const nextLng = Math.max(-180, Math.min(180, rememberedMapView.lng));
      map2.setView([nextLat, nextLng], nextZoom, { animate: false });
    } else {
      const franceBounds = L.latLngBounds(DEFAULT_FRANCE_BOUNDS);
      map2.fitBounds(franceBounds, { animate: false, padding: [0, 0] });
    }

    // Keep the satellite view clean: no opaque basemap underlay to avoid visual bleed-through.

    const initialIsoTime = new Date(currentTime + 'Z').toISOString();
    beginLoadingCycle();
    // Bound before it is added: Leaflet starts the first tiles synchronously inside addTo, and a
    // tile whose 'tileloadstart' was missed is never counted. The indicator then closed on its
    // no-start timeout after 900 ms, whatever was still loading.
    secondaryBaseLayerRef.current = createSecondaryBaseLayer(baseLayer, initialIsoTime, irStyle);
    const unbindBaseLoading = bindLayerLoading(secondaryBaseLayerRef.current);
    secondaryBaseLayerRef.current.addTo(map2);
    visOverlayLayerRef.current = createVisOverlayLayer(
      initialIsoTime,
      // Every variant below is picked from the base layer actually rendered, not from
      // `activeLayers`. Once the night fallback puts raw IR underneath, the only blend that
      // leaves it intact is `screen`: VIS is black at night, and both `luminosity` (RGB+VIS) and
      // `soft-light` (VIS alone) take that black and crush the IR base with it — RGB+VIS at night
      // measured 52/255 mean luminance against 116 for the identical IR data in every other mode
      // (issue #71). A GeoColour stand-in gets no VIS at all (`isVisOverlayEnabled`).
      isHybridMode && !nightFallbackBase,
      nightFallbackBase === 'ir',
      activeLayers.rgb && activeLayers.vis && !activeLayers.ir && !nightFallbackBase,
    );
    irOverlayLayerRef.current = createIrOverlayLayer(initialIsoTime, irStyle);

    const updateViewportCenter = () => {
      const center = map2.getCenter();
      setViewportCenter({ lat: center.lat, lng: center.lng });
      onMapViewChangeRef.current({
        lat: center.lat,
        lng: center.lng,
        zoom: map2.getZoom(),
      });
    };

    const handleMapLoading = () => {
      mapIsLoadingRef.current = true;
      if (loadingNoStartTimeoutRef.current !== null) {
        window.clearTimeout(loadingNoStartTimeoutRef.current);
        loadingNoStartTimeoutRef.current = null;
      }
      if (loadingIdleTimeoutRef.current !== null) {
        window.clearTimeout(loadingIdleTimeoutRef.current);
        loadingIdleTimeoutRef.current = null;
      }
      setIsMapLoading(true);
    };

    const handleMapLoad = () => {
      mapIsLoadingRef.current = false;
      maybeFinishLoading();
    };

    L.control.attribution({ position: 'bottomright' }).addTo(map2);
    map2.on('loading', handleMapLoading);
    map2.on('load', handleMapLoad);
    map2.on('moveend', updateViewportCenter);
    map2.on('zoomend', updateViewportCenter);
    updateViewportCenter();

    map2Instance.current = map2;
    setMapsReady(true);

    return () => {
      unbindBaseLoading();
      map2.off('loading', handleMapLoading);
      map2.off('load', handleMapLoad);
      map2.off('moveend', updateViewportCenter);
      map2.off('zoomend', updateViewportCenter);
      map2.remove();
      map2Instance.current = null;
      if (loadingIdleTimeoutRef.current !== null) {
        window.clearTimeout(loadingIdleTimeoutRef.current);
        loadingIdleTimeoutRef.current = null;
      }
      if (loadingNoStartTimeoutRef.current !== null) {
        window.clearTimeout(loadingNoStartTimeoutRef.current);
        loadingNoStartTimeoutRef.current = null;
      }
      if (loadingStuckTimeoutRef.current !== null) {
        window.clearTimeout(loadingStuckTimeoutRef.current);
        loadingStuckTimeoutRef.current = null;
      }
    };
    // Mount-only by design: this builds the Leaflet map. Re-running it for any of the values it
    // reads would tear the map down and rebuild it.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Loads a set of layers' tiles for `isoTime` into the browser's HTTP cache, without touching
   * what is on screen.
   *
   * Changing the time calls setParams(), setParams() calls redraw(), and redraw() calls
   * `_removeAllTiles()`: Leaflet wipes the map the instant the time changes and leaves it black
   * until every tile has come back from the server. On a large window under EUMETSAT's rate
   * limiting that takes about ten seconds — measured on 2560x1189: 103 of 110 tiles blank one
   * second after a single time step, still 55 blank at five seconds, back to 0 at nine. Stepping
   * again in the meantime restarts the wipe, which is the "tiles flicker then go black" of #79.
   *
   * Warming the cache first turns that reload into cache hits, so the previous frame simply stays
   * up until the new one is ready to appear all at once.
   *
   * The URLs come from Leaflet's own `getTileUrl` with the time temporarily swapped in, because a
   * hand-built URL would order its parameters differently and miss the cache. GetMap answers with
   * `cache-control: max-age=604800`, and neither these requests nor Leaflet's set `crossOrigin`,
   * so both land in the same cache partition.
   */
  /**
   * Whether what is on screen is worth protecting. Waiting for the new imagery only makes sense
   * if the frame it would replace is actually complete: during the initial load — or right after
   * one, when the app jumps to the verified latest slot — the map is still half empty, and
   * holding the switch back would just leave those holes on screen for longer.
   */
  const hasCompleteFrameOnScreen = () => {
    const container = map2Instance.current?.getContainer();
    if (!container) return false;
    const tiles = Array.from(container.querySelectorAll('img.leaflet-tile')) as HTMLImageElement[];
    if (tiles.length === 0) return false;
    const blank = tiles.filter((tile) => !tile.complete || tile.naturalWidth === 0).length;
    return blank / tiles.length < 0.1;
  };

  const prewarmTilesForTime = (
    layers: L.TileLayer.WMS[],
    canvasLayers: CanvasLayerWithUrls[],
    isoTime: string,
    onProgress: (done: number, total: number) => void,
  ) => {
    const map = map2Instance.current;
    const images: HTMLImageElement[] = [];
    const cancel = () => {
      for (const image of images) {
        image.onload = null;
        image.onerror = null;
        image.src = EMPTY_IMAGE_DATA_URL;
      }
      images.length = 0;
    };
    if (!map || layers.length === 0) return { promise: Promise.resolve(), cancel };

    // The coordinates Leaflet is *currently* showing, rather than a range recomputed from the
    // pixel bounds: it has to be exactly the set Leaflet will ask for after the switch, or the
    // warm-up pays for tiles nobody wants while the ones that matter still arrive cold.
    const urls: Array<{ url: string; cors: boolean }> = [];
    for (const layer of layers) {
      const anyLayer = layer as any;
      if (!anyLayer.wmsParams || typeof anyLayer.getTileUrl !== 'function') continue;
      const previousTime = anyLayer.wmsParams.time;
      anyLayer.wmsParams.time = isoTime;
      try {
        for (const tile of Object.values(anyLayer._tiles ?? {}) as any[]) {
          if (!tile?.current || !tile.coords) continue;
          urls.push({ url: anyLayer.getTileUrl(tile.coords), cors: false });
        }
      } finally {
        anyLayer.wmsParams.time = previousTime;
      }
    }
    // The canvas layers load with `crossOrigin` set, to read their pixels back: the warm-up must
    // ask the same way, or its responses land in another cache entry and are fetched again.
    for (const layer of canvasLayers) {
      const tileUrlsAt = layer.tileUrlsAt;
      if (!tileUrlsAt) continue;
      for (const tile of Object.values((layer as any)._tiles ?? {}) as any[]) {
        if (!tile?.current || !tile.coords) continue;
        for (const url of tileUrlsAt(map, tile.coords, isoTime)) urls.push({ url, cors: true });
      }
    }

    const total = urls.length;
    if (total === 0) return { promise: Promise.resolve(), cancel };

    let done = 0;
    const promise = new Promise<void>((resolve) => {
      const settle = () => {
        done += 1;
        onProgress(done, total);
        if (done >= total) resolve();
      };
      for (const { url, cors } of urls) {
        const image = new Image();
        if (cors) image.crossOrigin = 'Anonymous';
        image.onload = settle;
        image.onerror = settle;
        image.src = url;
        images.push(image);
      }
    });

    return { promise, cancel };
  };

  useEffect(() => {
    let cancelled = false;
    let applied = false;
    let prewarm: { cancel: () => void } | null = null;
    let switchTimeout: number | null = null;

    const cleanUp = () => {
      cancelled = true;
      prewarm?.cancel();
      if (switchTimeout !== null) {
        window.clearTimeout(switchTimeout);
        switchTimeout = null;
      }
    };

    try {
      const isoTime = new Date(currentTime + 'Z').toISOString();
      // A fog base is never asked for a time without a fog image (its daily gap, daylight): the
      // base keeps its frame, and the layer effect rebuilds it as GeoColour once `displayedTime`
      // has moved. Moved by `setParams`, it would be asked for that time first.
      const nextSolarElevation = getSolarElevation(new Date(currentTime + 'Z'), viewportCenter.lat, viewportCenter.lng);
      const baseMoves = baseLayer !== 'fog'
        || getDrawnBaseProduct(baseProduct, currentTime, nextSolarElevation) === 'fog';
      const movingBaseLayer = baseMoves ? secondaryBaseLayerRef.current : null;

      const applyTime = () => {
        if (cancelled || applied) return;
        applied = true;
        if (switchTimeout !== null) {
          window.clearTimeout(switchTimeout);
          switchTimeout = null;
        }
        // Whatever the warm-up still has in flight is now redundant: Leaflet is about to request
        // the same tiles itself, and leaving both running only splits the rate-limit budget.
        prewarm?.cancel();
        // `setParams` makes Leaflet redraw every tile immediately, abandoning whatever was still
        // in flight for the previous time — those abandoned tiles' `tileloadstart` already
        // marked tiles pending (bindLayerLoading, above) but their `tileload`/`tileerror`
        // counterpart never fires once Leaflet drops the tile, so without this reset the pending
        // count could never return to 0 again. That left the "Chargement des tuiles" modal stuck
        // open indefinitely on repeated/rapid time changes (scrubbing the time slider) until some
        // unrelated change (e.g. toggling a layer, which does call beginLoadingCycle() below)
        // happened to reset it. beginLoadingCycle() is idempotent — safe to call on every time
        // change, including the initial one right after the mount effect already called it.
        beginLoadingCycle();
        movingBaseLayer?.setParams({ time: isoTime } as any);
        irFallbackBaseLayerRef.current?.setParams({ time: isoTime, styles: irStyle } as any);
        visOverlayLayerRef.current?.setParams({ time: isoTime } as any);
        irOverlayLayerRef.current?.setParams({ time: isoTime } as any);
        overlayLayersAt(currentTime).forEach((layer) => layer.setParams({ time: isoTime } as any));
        // The canvas layers and the blend follow, in the same render as the base layer's switch.
        setDisplayedTime(currentTime);
      };

      // Only the layers actually on the map: `getTileUrl` reads `layer._map`, and the IR fallback
      // and IR overlay are both added conditionally.
      const layers = [
        movingBaseLayer,
        irFallbackBaseLayerRef.current,
        visOverlayLayerRef.current,
        irOverlayLayerRef.current,
        ...overlayLayersAt(currentTime),
      ].filter((layer): layer is L.TileLayer.WMS => Boolean(layer) && Boolean((layer as any)._map));

      // Nothing to preserve on the very first pass: the mount effect built these layers with this
      // time already, and redrawing them here would fetch the whole grid a second time.
      const alreadyShowingThisTime =
        layers.length > 0 && layers.every((layer) => (layer as any).wmsParams?.time === isoTime);
      if (alreadyShowingThisTime) {
        // oxlint-disable-next-line react/set-state-in-effect
        setDisplayedTime(currentTime);
        return cleanUp;
      }

      if (layers.length === 0 || !map2Instance.current || !hasCompleteFrameOnScreen()) {
        applyTime();
        return cleanUp;
      }

      // The modal has to stand in for the wait, since Leaflet isn't loading anything yet: the
      // whole point is that the map still shows the previous frame while this runs.
      // Deliberate: the indicator has to open as the prewarm starts, before Leaflet loads anything.
      // oxlint-disable-next-line react/set-state-in-effect
      setIsMapLoading(true);
      const canvasLayers = [irCloudOnlyLayerRef.current, fireHotspotLayerRef.current]
        .filter((layer): layer is CanvasLayerWithUrls => Boolean(layer) && Boolean((layer as any)._map));
      const warm = prewarmTilesForTime(layers, canvasLayers, isoTime, (done, total) => {
        if (cancelled) return;
        setLoadingTileCount(Math.max(0, total - done));
        setLoadingProgress(Math.max(0, Math.min(99, Math.round((done / total) * 100))));
      });
      prewarm = warm;
      switchTimeout = window.setTimeout(applyTime, TIME_PREWARM_TIMEOUT_MS);
      void warm.promise.then(applyTime);
    } catch (e) {
      console.warn('Invalid time format', e);
    }

    return cleanUp;
    // `irStyle` changes are handled by the layer-building effect, which recreates the layers; a
    // second path here would refetch the grid for a change already taken care of.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTime]);

  useEffect(() => {
    hybridTileCacheRef.current.clear();
    hybridTileCacheOrderRef.current = [];

    const map2 = map2Instance.current;
    if (!map2) return;

    beginLoadingCycle();

    // `currentTimeRef`, not `currentTime`: this effect rebuilds every WMS layer from scratch, and
    // rebuilding means Leaflet drops all their tiles and refetches the grid. Doing that on a time
    // change blanked the map for as long as the refetch took — about ten seconds on a large
    // window under EUMETSAT's rate limiting (issue #79). Layer *identity* depends on the mode and
    // the style; the time is only a parameter, and the effect above now hands it over with
    // `setParams` once the new imagery is cached.
    const isoTime = new Date(currentTimeRef.current + 'Z').toISOString();
    // The base is rebuilt at the requested time right away, so the canvas layers move with it.
    // oxlint-disable-next-line react/set-state-in-effect
    setDisplayedTime(currentTimeRef.current);
    secondaryBaseLayerRef.current?.remove();
    // `baseLayer` was decided at `displayedTime`; the layer is built at the requested time, which
    // can be in fog's daily gap while a time switch is still warming up. GeoColour then, as the
    // next render would decide anyway.
    const rebuildSolarElevation = getSolarElevation(new Date(currentTimeRef.current + 'Z'), viewportCenter.lat, viewportCenter.lng);
    const rebuildBase = baseLayer === 'fog'
      && getDrawnBaseProduct(baseProduct, currentTimeRef.current, rebuildSolarElevation) !== 'fog'
      ? 'geocolour'
      : baseLayer;
    // Each layer is bound before it is added, as in the mount effect: addTo starts tiles at once.
    secondaryBaseLayerRef.current = createSecondaryBaseLayer(rebuildBase, isoTime, irStyle);
    const unbindBaseLoading = bindLayerLoading(secondaryBaseLayerRef.current);
    secondaryBaseLayerRef.current.addTo(map2);

    if (irFallbackBaseLayerRef.current && map2.hasLayer(irFallbackBaseLayerRef.current)) {
      irFallbackBaseLayerRef.current.remove();
    }
    irFallbackBaseLayerRef.current = createIrFallbackBaseLayer(isoTime, irStyle);
    const unbindIrFallbackLoading = bindLayerLoading(irFallbackBaseLayerRef.current);
    if (isVisIrMode && baseLayer !== 'ir' && cloudOnlyIrNightFloor > 0.01) {
      // Crossfades a bright raw-IR layer in underneath the cloud-only composite as dusk
      // approaches: the composite is blended in `mix-blend-mode: color`, which takes its
      // luminosity from the VIS backdrop, so it necessarily dims as VIS does. Brightening the
      // backdrop itself here (rather than just the composite's own alpha) is what lets the
      // whole stack ramp up smoothly instead of jumping the moment baseLayer hard-switches to
      // raw IR (see isNightFallbackActive) — by then cloudOnlyIrNightFloor is already 1, so
      // this layer is already at full opacity and looks identical to the post-switch base layer.
      // Kept in sync with further solar-elevation-driven changes (panning) by the dedicated
      // cloud-only-IR effect below, not here — this effect only runs on mode/time/style changes.
      irFallbackBaseLayerRef.current.addTo(map2);
      irFallbackBaseLayerRef.current.setOpacity(cloudOnlyIrNightFloor);
    }

    if (visOverlayLayerRef.current && map2.hasLayer(visOverlayLayerRef.current)) {
      visOverlayLayerRef.current.remove();
    }
    if (irOverlayLayerRef.current && map2.hasLayer(irOverlayLayerRef.current)) {
      irOverlayLayerRef.current.remove();
    }

    visOverlayLayerRef.current = createVisOverlayLayer(
      isoTime,
      // Every variant below is picked from the base layer actually rendered, not from
      // `activeLayers`. Once the night fallback puts raw IR underneath, the only blend that
      // leaves it intact is `screen`: VIS is black at night, and both `luminosity` (RGB+VIS) and
      // `soft-light` (VIS alone) take that black and crush the IR base with it — RGB+VIS at night
      // measured 52/255 mean luminance against 116 for the identical IR data in every other mode
      // (issue #71). A GeoColour stand-in gets no VIS at all (`isVisOverlayEnabled`).
      isHybridMode && !nightFallbackBase,
      nightFallbackBase === 'ir',
      activeLayers.rgb && activeLayers.vis && !activeLayers.ir && !nightFallbackBase,
    );
    irOverlayLayerRef.current = createIrOverlayLayer(isoTime, irStyle);

    const unbindVisOverlayLoading = bindLayerLoading(visOverlayLayerRef.current);
    const unbindIrOverlayLoading = bindLayerLoading(irOverlayLayerRef.current);

    const visOverlayLayer = visOverlayLayerRef.current;
    const irOverlayLayer = irOverlayLayerRef.current;

    visOverlayLayer.setParams({ time: isoTime } as any);
    irOverlayLayer.setParams({ time: isoTime, styles: irStyle } as any);

    if (overlayFadeInTimeoutRef.current !== null) {
      window.clearTimeout(overlayFadeInTimeoutRef.current);
      overlayFadeInTimeoutRef.current = null;
    }
    if (overlayFadeOutTimeoutRef.current !== null) {
      window.clearTimeout(overlayFadeOutTimeoutRef.current);
      overlayFadeOutTimeoutRef.current = null;
    }

    if (isVisOverlayEnabled) {
      if (!map2.hasLayer(visOverlayLayer)) {
        visOverlayLayer.addTo(map2);
      }
      visOverlayLayer.setOpacity(0);
      overlayFadeInTimeoutRef.current = window.setTimeout(() => {
        visOverlayLayerRef.current?.setOpacity(currentVisOverlayOpacity);
        overlayFadeInTimeoutRef.current = null;
      }, 50);
    } else if (map2.hasLayer(visOverlayLayer)) {
      visOverlayLayer.setOpacity(0);
      overlayFadeOutTimeoutRef.current = window.setTimeout(() => {
        if (visOverlayLayerRef.current && map2.hasLayer(visOverlayLayerRef.current)) {
          visOverlayLayerRef.current.remove();
        }
        overlayFadeOutTimeoutRef.current = null;
      }, 500);
    }

    if (isCloudOnlyIrMode) {
      if (map2.hasLayer(irOverlayLayer)) {
        irOverlayLayer.remove();
      }
      // The cloud-only IR canvas layer itself is created/refreshed by a dedicated
      // effect below, keyed only on the inputs that actually affect its pixels.
      // This avoids tearing down the (network-heavy) WMS base/overlay layers above
      // just because the cloud-detection mask weight nudged slightly on map pan.
    } else if (isIrOverlayEnabled) {
      if (!map2.hasLayer(irOverlayLayer)) {
        irOverlayLayer.addTo(map2);
      }
      irOverlayLayer.setOpacity(activeLayers.rgb ? effectiveHybridIrOpacity : sandwichOpacity);
    } else if (map2.hasLayer(irOverlayLayer)) {
      irOverlayLayer.remove();
    }

    return () => {
      unbindBaseLoading();
      unbindIrFallbackLoading();
      unbindVisOverlayLoading();
      unbindIrOverlayLoading();
      if (overlayFadeInTimeoutRef.current !== null) {
        window.clearTimeout(overlayFadeInTimeoutRef.current);
        overlayFadeInTimeoutRef.current = null;
      }
      if (overlayFadeOutTimeoutRef.current !== null) {
        window.clearTimeout(overlayFadeOutTimeoutRef.current);
        overlayFadeOutTimeoutRef.current = null;
      }
    };
    // Deliberately narrow. `currentTime` is absent because including it made `setParams` wipe the
    // entire tile grid on every time change (PR #82), and the opacities are applied by the sync
    // effect below instead of by tearing these layers down.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    baseLayer,
    irStyle,
    isHybridMode,
    isVisIrMode,
    isRgbIrMode,
    isCloudOnlyIrMode,
    isIrOverlayEnabled,
    isVisOverlayEnabled,
  ]);

  // Cloud-only IR canvas layer: split out from the effect above so that panning
  // (which continuously nudges cloudOnlyIrVisMaskWeight via solar elevation) only
  // regenerates this one already-cached canvas layer instead of tearing down and
  // re-fetching every WMS base/overlay layer on the map.
  useEffect(() => {
    const map2 = map2Instance.current;
    if (!map2 || !isCloudOnlyIrMode) {
      if (irCloudOnlyLayerRef.current && map2?.hasLayer(irCloudOnlyLayerRef.current)) {
        irCloudOnlyLayerRef.current.remove();
      }
      return;
    }

    const isoTime = new Date(displayedTime + 'Z').toISOString();

    if (irCloudOnlyLayerRef.current && map2.hasLayer(irCloudOnlyLayerRef.current)) {
      irCloudOnlyLayerRef.current.remove();
    }
    irCloudOnlyLayerRef.current = createCloudOnlyIrLayer(map2Instance, hybridTileCacheRef, hybridTileCacheOrderRef, isoTime, irStyle, cloudOnlyIrVisMaskWeight, !isVisIrMode, cloudOnlyIrNightFloor);
    const unbindHybridLoading = bindLayerLoading(irCloudOnlyLayerRef.current);
    irCloudOnlyLayerRef.current.addTo(map2);
    irCloudOnlyLayerRef.current.setOpacity(effectiveCloudOnlyIrOpacity);

    // Keep the dusk crossfade layer (mounted by the effect above, which doesn't re-run on pan)
    // in sync with cloudOnlyIrNightFloor as solar elevation drifts while panning.
    const irFallback = irFallbackBaseLayerRef.current;
    if (isVisIrMode && irFallback) {
      if (cloudOnlyIrNightFloor > 0.01) {
        if (!map2.hasLayer(irFallback)) {
          irFallback.addTo(map2);
        }
        irFallback.setOpacity(cloudOnlyIrNightFloor);
      } else if (map2.hasLayer(irFallback)) {
        irFallback.remove();
      }
    }

    return () => {
      unbindHybridLoading();
    };
    // The opacities are applied by the sync effect below rather than by rebuilding this layer:
    // panning nudges the mask weight continuously, and this canvas layer is expensive to remake.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isCloudOnlyIrMode, isVisIrMode, displayedTime, irStyle, cloudOnlyIrVisMaskWeight, cloudOnlyIrNightFloor]);

  // Fire hotspot overlay: isolated from the WMS base/overlay effect above for the same reason
  // as the cloud-only-IR canvas layer — its thresholds are tuned live via sliders, and bundling
  // it into the big rebuild effect would force a full tile refetch of every other layer on
  // every threshold tweak. Thresholds are the debounced copy (see above) so dragging a slider
  // doesn't tear the layer down on every intermediate value. Its tile loading is deliberately
  // NOT wired into bindLayerLoading/the shared "Chargement des tuiles" indicator: that banner is
  // meant for the base satellite imagery, and wiring this lightweight, client-side-recomputed
  // overlay into it made every threshold tweak look like the whole map was reloading.
  useEffect(() => {
    const map2 = map2Instance.current;
    if (!map2 || !fireHotspotEnabled) {
      if (fireHotspotLayerRef.current && map2?.hasLayer(fireHotspotLayerRef.current)) {
        fireHotspotLayerRef.current.remove();
      }
      return;
    }

    const isoTime = new Date(displayedTime + 'Z').toISOString();

    if (fireHotspotLayerRef.current && map2.hasLayer(fireHotspotLayerRef.current)) {
      fireHotspotLayerRef.current.remove();
    }
    fireHotspotLayerRef.current = createFireHotspotLayer(map2Instance, fireHotspotTileCacheRef, fireHotspotTileCacheOrderRef, isoTime, debouncedFireHotspotThresholds);
    fireHotspotLayerRef.current.addTo(map2);
    fireHotspotLayerRef.current.setOpacity(fireHotspotOpacity);
    // `fireHotspotOpacity` is applied by the opacity-sync effect below, which lists it. Adding it
    // here would rebuild the whole hotspot layer on every drag of the slider.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [fireHotspotEnabled, displayedTime, debouncedFireHotspotThresholds]);

  // Overlays: built when switched on, at the time on screen, then moved by `setParams` with the
  // other WMS layers (the time effect above), so they switch in the same frame as the base. Left
  // out of the loading indicator, like the fire layer: it is meant for the satellite imagery.
  // Decided from `displayedTime`, not `currentTime`: a layer built at the requested time while the
  // base still shows an older one before the overlay's first image would be asked for that older
  // time, and the server would answer with its first image. Coming from before it, the overlay
  // appears once the base has switched.
  const drawnOverlays = getDrawnOverlays(overlays, displayedTime);
  const drawnOverlaysKey = drawnOverlays.join(',');
  useEffect(() => {
    const map2 = map2Instance.current;
    const layers = overlayLayersRef.current;
    layers.forEach((layer, id) => {
      if (map2 && drawnOverlays.includes(id)) return;
      layer.remove();
      layers.delete(id);
    });
    if (!map2) return;
    const isoTime = new Date(displayedTime + 'Z').toISOString();
    drawnOverlays.forEach((id) => {
      if (layers.has(id)) return;
      const layer = createOverlayLayer(id, isoTime, overlayOpacity[id], rainMinimum);
      layer.addTo(map2);
      layer.getContainer()?.style.setProperty('mix-blend-mode', overlayBlend[id]);
      layers.set(id, layer);
    });
    // Keyed on the set alone: a time change moves these layers with `setParams` instead, and an
    // opacity change goes through `setOpacity` in the effect below.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [drawnOverlaysKey]);

  const overlayOpacityKey = OVERLAY_IDS.map((id) => overlayOpacity[id]).join(',');
  useEffect(() => {
    overlayLayersRef.current.forEach((layer, id) => layer.setOpacity(overlayOpacity[id]));
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayOpacityKey]);

  // The blend sits on the layer's container: Leaflet panes are stacking contexts, so it mixes
  // with the imagery and the fires under it in the tile pane, not with the borders and cities.
  const overlayBlendKey = OVERLAY_IDS.map((id) => overlayBlend[id]).join(',');
  useEffect(() => {
    overlayLayersRef.current.forEach((layer, id) => {
      layer.getContainer()?.style.setProperty('mix-blend-mode', overlayBlend[id]);
    });
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayBlendKey]);

  useEffect(() => {
    const layer = overlayLayersRef.current.get('precipitation');
    const params = getOverlayWmsParams('precipitation', rainMinimum);
    // A layer just built already has this style: `setParams` would fetch every tile again.
    if (layer && (layer as any).wmsParams?.sld_body !== params.sld_body) layer.setParams(params as any);
    // Only a change of threshold moves it. `overlayLayersRef` is a ref.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [rainMinimum]);

  useEffect(() => {
    const map2 = map2Instance.current;
    const visOverlayLayer = visOverlayLayerRef.current;
    const irOverlayLayer = irOverlayLayerRef.current;
    const irCloudOnlyLayer = irCloudOnlyLayerRef.current;

    if (map2 && visOverlayLayer && isVisOverlayEnabled && map2.hasLayer(visOverlayLayer)) {
      visOverlayLayer.setOpacity(currentVisOverlayOpacity);
    }
    if (map2 && !isHybridMode && irOverlayLayer && isIrOverlayEnabled && map2.hasLayer(irOverlayLayer)) {
      irOverlayLayer.setOpacity(activeLayers.rgb ? effectiveHybridIrOpacity : sandwichOpacity);
    }
    if (map2 && isCloudOnlyIrMode && irCloudOnlyLayer && map2.hasLayer(irCloudOnlyLayer)) {
      irCloudOnlyLayer.setOpacity(effectiveCloudOnlyIrOpacity);
    }
    if (map2 && fireHotspotEnabled && fireHotspotLayerRef.current && map2.hasLayer(fireHotspotLayerRef.current)) {
      fireHotspotLayerRef.current.setOpacity(fireHotspotOpacity);
    }
  }, [
    baseLayer,
    activeLayers.rgb,
    activeLayers.ir,
    currentVisOverlayOpacity,
    effectiveCloudOnlyIrOpacity,
    effectiveHybridIrOpacity,
    fireHotspotEnabled,
    fireHotspotOpacity,
    isHybridMode,
    isVisIrMode,
    isRgbIrMode,
    isCloudOnlyIrMode,
    isIrOverlayEnabled,
    isVisOverlayEnabled,
    sandwichOpacity,
  ]);

  useEffect(() => {
    const map2 = map2Instance.current;
    if (!mapsReady || !map2) return;

    const loadLines = (url: string, what: string): Promise<GeoJSON.GeoJsonObject | null> => fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(decodeLineDataset)
      .catch((err) => {
        console.error(`Could not load ${what}:`, err);
        return null;
      });
    const borderStyle = { color: `rgba(255, 255, 255, ${borderStrokeOpacity})`, weight: 1, fillOpacity: 0 };
    const departmentsStyle = { color: `rgba(225, 225, 230, ${departmentsStrokeOpacity})`, weight: 1, fillOpacity: 0 };

    // Nothing is requested until an overlay is actually wanted: with all three off, which is the
    // default, the map costs no dataset at all. Each layer carries its credit, which the attribution
    // control shows while the layer is on the map.
    if (mapOptions.showBorders && !map2BordersRef.current) {
      const layer = L.geoJSON(undefined, { style: borderStyle, interactive: false, attribution: NATURAL_EARTH_ATTRIBUTION });
      map2BordersRef.current = layer;
      bordersDataRef.current = loadLines(BORDERS_DATA_URL, 'borders').then((data) => {
        if (data) layer.addData(data);
        return data;
      });
    }
    if (mapOptions.showFranceDepartments && !map2DepartmentsRef.current) {
      const layer = L.geoJSON(undefined, { style: departmentsStyle, interactive: false, attribution: IGN_ATTRIBUTION });
      map2DepartmentsRef.current = layer;
      departmentsDataRef.current = loadLines(DEPARTMENTS_DATA_URL, 'France departments').then((data) => {
        if (data) layer.addData(data);
        return data;
      });
    }
    if (mapOptions.showCities && !map2CitiesRef.current) {
      map2CitiesRef.current = L.layerGroup([], { attribution: NATURAL_EARTH_ATTRIBUTION });
      cityLoadPromiseRef.current = fetch(CITIES_DATA_URL)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json() as Promise<{ cities?: Array<[number, number, number, string]> }>;
        })
        .then((data) => {
          cityFeaturesRef.current = (data.cities ?? []).map(([lng, lat, population, name]) => ({ lng, lat, population, name }));
        })
        .catch((err) => {
          console.error('Could not load city labels:', err);
          cityFeaturesRef.current = [];
        });
    }

    map2BordersRef.current?.setStyle(borderStyle);
    map2DepartmentsRef.current?.setStyle(departmentsStyle);

    const toggle = (layer: L.Layer | null, visible: boolean) => {
      if (!layer) return;
      if (visible && !map2.hasLayer(layer)) layer.addTo(map2);
      if (!visible && map2.hasLayer(layer)) layer.remove();
    };
    toggle(map2BordersRef.current, mapOptions.showBorders);
    toggle(map2DepartmentsRef.current, mapOptions.showFranceDepartments);
    toggle(map2CitiesRef.current, mapOptions.showCities);

    const refreshCityLabels = async () => {
      const layer = map2CitiesRef.current;
      if (!layer || !mapOptions.showCities) return;
      await cityLoadPromiseRef.current;
      renderCityLabelsOnMap(map2, layer, getVisibleCities(map2.getBounds(), map2.getZoom()));
    };
    if (mapOptions.showCities) void refreshCityLabels();

    map2.on('moveend zoomend', refreshCityLabels);
    return () => {
      map2.off('moveend zoomend', refreshCityLabels);
    };
    // `borderStrokeOpacity` and `departmentsStrokeOpacity` are clamps *of* `mapOptions`, which is
    // already listed, and `renderCityLabelsOnMap` is a pure renderer recreated on every pass.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [mapOptions, mapsReady]);

  /**
   * "Réessayer" on the imagery-unavailable banner. Redraws the layers already on the map rather
   * than building new ones: every tile is unloaded and requested again, with a fresh retry budget.
   */
  const retryImagery = () => {
    beginLoadingCycle();
    [
      secondaryBaseLayerRef.current,
      irFallbackBaseLayerRef.current,
      visOverlayLayerRef.current,
      irOverlayLayerRef.current,
      irCloudOnlyLayerRef.current,
      fireHotspotLayerRef.current,
      ...overlayLayersRef.current.values(),
    ].forEach((layer) => {
      if (layer && (layer as any)._map) layer.redraw();
    });
  };

  return {
    drawnBaseProduct,
    fogStandInReason,
    cityLoadPromiseRef,
    effectiveHybridVisOpacity,
    effectiveSandwichOpacity,
    getVisibleCities,
    nightFallbackBase,
    isRgbVisOnlyMode,
    rgbVisOnlyNightBrightness,
    bordersDataRef,
    departmentsDataRef,
    map2Instance,
    map2Ref,
    isImageryUnavailable,
    isMapLoading,
    loadingProgress,
    loadingTileCount,
    retryImagery,
    solarElevation,
  };
}