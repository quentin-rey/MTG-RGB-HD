# Leaflet map

- **`useDualMapLeaflet.ts`** — the Leaflet integration hook. Owns the single
  Leaflet map via raw `L.Map`/`L.TileLayer.WMS`/`L.GeoJSON` refs (manual
  imperative Leaflet wired through `useRef`/`useEffect`, no react-leaflet).
  Handles WMS tile layer creation/updates per active layer combination,
  border/department/city overlays, tile loading progress tracking, and the
  LRU caches of computed canvas tiles. What does not need the hook's state is
  in `map/`: `wmsLayers.ts` (the WMS tile layers), `cloudOnlyLayer.ts` and
  `fireLayer.ts` (the canvas layers, built with the cache they use),
  `canvasTiles.ts` (their requests, retry and cancellation), `tileCache.ts`
  (`TileCache`, 320 tiles per layer) and `cityLabels.ts` (which cities show,
  and their labels). Tile counting, retries and the loading indicator stay in
  the hook. Canvas tiles and the export share `buildWmsUrl` (`wmsUrl.ts`).

  Leaflet measures its container when the map is created, so `main.tsx` waits
  for the stylesheet before rendering: WebKit can run the app first, and the
  map then kept a height of 0 (missing tiles, no borders in the export).

  Overlay data is loaded **on first activation only** (`bordersDataRef`,
  `departmentsDataRef`, `cityLoadPromiseRef`, all promises so an export can
  await them); all three used to load at startup, 25 MB per visit with every
  overlay off. All three ship with the app, under `public/data/`, so the
  only host the app talks to is EUMETSAT's. Cities are a 216 KB
  `[lng, lat, population, name]` trim of Natural Earth's 19.4 MB file
  (`npm run data:cities`). Borders are Natural Earth's 1:10m land boundaries
  and coastline as lines, kept within the disk MTG sees, simplified to
  0.002°: 1.5 MB, 0.6 MB compressed, where 14.6 MB of country polygons used to
  come from GitHub. Departments are IGN's ADMIN EXPRESS COG CARTO PE (Licence
  Ouverte), 0.5 MB, 0.2 MB compressed (`npm run data:geo` for both). Their
  lines are stored as integers in 1/10 000 degree, each point as the
  difference from the one before; `decodeLineDataset` turns a file back into
  one `MultiLineString` feature, so each layer is a single SVG path. Each layer
  carries its credit as its Leaflet `attribution` (Natural Earth for borders
  and cities, IGN for departments): the attribution control shows it only
  while the layer is on the map. The export draws from the raw data, never from
  a Leaflet layer, and names the sources it drew in the watermark
  (`getWatermarkText`). City names go through `escapeHtml` because `divIcon` uses
  innerHTML. There used to be a hidden 1px second map; it only carried a copy
  of the overlays and is gone.

  Overlays from `OVERLAYS` (rain, then lightning) are plain WMS tile layers,
  each at its own opacity (built with it, then `setOpacity` when its slider
  moves, without rebuilding the layer), from z-index 350 in registry order, so rain areas sit under lightning, all
  above the fire layer (340) and below the borders and cities in the overlay
  pane, the order the export draws them in. Each layer's blend
  (`overlayBlend`) is the `mix-blend-mode` of its container: Leaflet panes
  are stacking contexts, so it mixes with the imagery and the fires in the
  tile pane, never with the borders and cities. Rain also carries its
  threshold style as a WMS parameter (`sld_body`, from `buildRainSld`): it is
  in every tile URL, and a new threshold is one `setParams`, skipped when the
  layer was just built with it. Always `image/png`:
  `image/vnd.jpeg-png` can come back as an opaque JPEG, which for a layer
  empty almost everywhere would hide the map. They are built when switched on
  and then moved with `setParams` by the time effect, with the other WMS
  layers, so they switch in the same frame as the base; that effect skips an
  overlay with no image at the new time (`overlayLayersAt`). Which overlays
  exist is decided from `displayedTime`, not `currentTime`: built at the
  requested time while the base still shows one before the first image, the
  layer would be asked for that older time and get the first image back.
  Like the fire layer, they stay out of the loading indicator.

  The "Chargement des tuiles" indicator (`bindLayerLoading`) is the one piece
  here that is easy to get subtly wrong, and did get it wrong twice (issue
  #49). Two rules:
  1. **A tile that fires `tileloadstart` has four possible ends, not two.**
     `tileload` and `tileerror` are the obvious pair; `tileunload` fires when
     a still-in-flight tile is pruned; and `tileabort` fires when Leaflet's
     zoom handler calls `GridLayer._abortLoading()`, which drops every
     in-flight tile from a stale zoom level. `_abortLoading` deletes the tile
     from `_tiles` directly (bypassing `_removeTile`, so **no** `tileunload`)
     and overwrites the img's `onload`/`onerror` with `falseFn` (so **no**
     `tileload`/`tileerror`) — `tileabort` is the *only* signal those tiles
     ever emit. Missing it is what made zooming wedge the modal open forever:
     measured on one 20-gesture zoom burst, 204 starts / 49 loads / 155
     aborts, and the modal sat at exactly 155 pending.
  2. **The layer-level `load` event has the same hole.** Leaflet fires it
     only from `_tileReady`, which aborted tiles never reach, so a layer
     whose last in-flight tiles were all aborted stays `_loading` forever.
     Don't treat `loading`/`load` as a reliable balanced pair.

  Because of both, the pending-tile and loading-layer totals are **derived**
  (`countPendingTiles`/`countLoadingLayers`, summed over the per-layer
  `layerLoadStatesRef` entries) rather than kept as `+1`/`-1` counters, and
  tiles are tracked individually by `x:y:z` key so any end-event resolves the
  right tile exactly once. Don't refactor these back into plain counters —
  that's precisely the shape that leaked. The 12s `loadingStuckTimeoutRef`
  watchdog is a last-resort net, not the mechanism: if a change makes the
  indicator depend on it to close, the accounting is broken again. Verify
  with fast alternating zoom (wheel *and* buttons) after letting the app sit
  idle >12s, so no watchdog is armed to mask the leak.

  Three more rules about this indicator, from the UX-01 and UX-02 audit fixes:
  1. **Bind a layer before adding it.** Leaflet starts the first tiles
     synchronously inside `addTo`, so a `bindLayerLoading` call after it
     misses their `tileloadstart`. The base layer used to be bound that way:
     its first screenful was never counted, and the indicator closed on its
     900 ms no-start timeout while every tile was still loading.
  2. **The watchdog measures silence, not age.** Each tile that starts or
     ends pushes back a watchdog already running (`extendLoadingWatchdog`), so
     it fires only after 12 s without progress. Under the rate limit, tiles
     can trickle in for longer than 12 s. Progress never arms a watchdog,
     only `beginLoadingCycle` does, so the zoom check above still works.
  3. **Failures are derived per tile too.** Each binding records how its
     tiles ended (`loadedKeys`, `failedKeys`). A tile counts as failed once
     its first retry has failed as well (`TILE_FAILED_AFTER_ERRORS`), and
     leaves both sets when Leaflet unloads it. When at least half of the
     tiles failed, `isImageryUnavailable` shows the "Images indisponibles"
     banner. Its "Réessayer" button calls `retryImagery`, which redraws the
     existing layers (new tiles, fresh retry budget) without rebuilding them.
  4. **Canvas tiles retry inside their layer.** The fire and cloud-only IR
     tiles are not retried from `tileerror`: replaying a tile would re-run
     every request of its composite. Each of their WMS requests goes through
     `loadCanvasTileImage`, which tries a failed request once more after
     `CANVAS_TILE_RETRY_DELAY_MS` (2.5 s, with jitter) and only then lets the
     tile report its error. Once, not four times: the tile holds the loading
     indicator while it waits. A tile discarded meanwhile cancels the wait too.

  Back to that hybrid LRU cache: its key buckets the continuous
  VIS mask weight to 1 decimal (10 buckets) rather than 2 — keying on the raw
  2-decimal weight meant almost every pan tick minted a near-duplicate entry
  for the same physical tile, so the cache mostly missed instead of serving
  hits; 1 decimal is visually indistinguishable in this blend and cuts key
  churn ~10x. Don't tighten that rounding back up without re-checking cache
  hit behavior while panning in a hybrid/cloud-only-IR mode. The WMS
  base/overlay tile layers and
  the cloud-only-IR canvas layer are recreated in **separate effects**
  on purpose: the cloud-detection mask weight changes continuously with pan
  (via solar elevation), and bundling it into the same effect as the WMS
  layers used to force a full tile refetch of every layer on every pan/zoom
  release while in an IR-blended mode. `getVisibleCityFeatures` (the "Villes"
  overlay's per-render city selection) filters the Natural Earth populated-places
  dataset by population threshold and viewport bounds per zoom, then greedily
  keeps the highest-population candidate first and drops any lower-population
  one within 40px (projected via `L.CRS.EPSG3857.latLngToPoint(latlng, zoom)`,
  not a live map instance, since this function only receives bounds+zoom) of an
  already-kept city. Without this, real conurbations that project close
  together on screen at low/mid zoom (Rhine-Ruhr, or Lille/Antwerp/Lyon/Turin
  at a wide Europe view) render dot+label pairs crammed on top of each other,
  which reads as "the city layer doesn't track zoom correctly" since
  nearby-but-distinct cities become indistinguishable clutter. Dots far
  enough apart can still have their names collide, a long name running into
  the next city (Clermont-Ferrand into Lyon): the smaller city is also dropped
  when its estimated label box (`estimateCityLabelBox`, no text measuring)
  overlaps a kept one (`labelBoxesOverlap`). The box covers both renderers,
  the export's font a pixel larger than the map's. If you change
  `minPopulation`/`hardLimit` per zoom, re-check crowded regions (Benelux/
  Rhineland, Po valley) still look decluttered rather than re-introducing the
  same clutter at a different city count. Separately: the `.city-label` CSS
  rule (`DualMapViewer.tsx`) must **not** set its own `position`. Leaflet's
  own `.leaflet-marker-icon` rule already sets `position: absolute` on this
  element, which is what makes every city marker sit purely on its
  `transform: translate3d(...)` (i.e. its true lat/lng) regardless of DOM
  order. A prior version of this rule added `position: relative` (to anchor
  the `.city-dot` child's `position: absolute`), which overrides Leaflet's
  `absolute` with a different positioned value and knocks every marker out of
  transform-only placement into normal document flow — markers then stack
  top-to-bottom by insertion order (roughly population rank) instead of their
  real coordinate. The most populous cities (added first, near-zero
  accumulated stack height) still looked approximately right, which is why
  this reads as "some cities are on the wrong country" rather than an
  obvious, uniform break: only lower down the population-sorted list does
  the accumulated offset grow large enough to be visibly wrong. Caught by
  comparing a marker's `getBoundingClientRect()` against its own inline
  `transform` value — they must always agree; comparing two different derived
  values (e.g. the transform against `map.project()` of the same lat/lng)
  won't catch this class of bug, since both sides make the same assumption.
  `.city-dot`'s `position: absolute` still works with no explicit position on
  `.city-label`, since Leaflet's own `absolute` is already a valid containing
  block for it.

- **Changing the time switches every layer at once.** `applyTime` first
  prewarms the new time (`prewarmTilesForTime`, up to
  `TIME_PREWARM_TIMEOUT_MS`): the WMS tile URLs, and the source URLs of the
  canvas layers, which each expose `tileUrlsAt(map, coords, isoTime)` and are
  loaded with `crossOrigin` so they hit the same cache entry the canvas will
  read. Only then does it call `setParams` on the WMS layers and set
  `displayedTime`. The fire and cloud-only IR layers, and the solar elevation
  that drives the night blend, follow `displayedTime`, never `currentTime`:
  keyed on `currentTime`, they used to switch the moment the slider moved,
  so on a slow server the fires of the new time sat over the base of the old
  one for seconds. `e2e/time-switch.spec.ts` delays one time by 3 s and
  checks that no layer shows it before the base does.
