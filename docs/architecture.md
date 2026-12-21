# Architecture

## Entry chain

`index.html` → `src/main.tsx` → `src/App.tsx` → `src/components/DualMapViewer.tsx`
(the entire application is one feature component tree rooted here). `server.ts`
is a thin Express wrapper that runs Vite in middleware mode for dev, or serves
`dist/` statically in production, under `/MTG-RGB-HD/`. There is no fallback to
`index.html`: a missing script must answer 404, not HTML.

## Modules in `src/components/`

The app is not split by "feature folders" — it's split by **concern**, with
`DualMapViewer.tsx` as the orchestrator that wires everything together:

- **`dualMapViewerShared.ts`** — no React: constants (WMS URL, layer IDs, IR
  style variants, localStorage key registry `STORAGE_KEYS`, default map
  bounds/center), shared types (`ActiveLayers`, `MapOptions`, `ExportKind`,
  `MapViewState`, `IrStyle`, `HdEnhancementPreset`), localStorage read/write
  helpers, and solar-elevation math (`getSolarElevation` /
  `getDaylightVisFactor`, used to auto-attenuate VIS brightness at night).
  This is also the **single source of truth for layer-blending math**, used
  by both `useDualMapLeaflet.ts` (live view) and `dualMapExport.ts` (still/GIF
  export) so the two renderers can't silently drift apart — they used to
  duplicate this logic with slightly different formulas:
  - `computeLayerBlendState()` — derives every opacity/mode flag (base layer,
    RGB↔IR night transition, cloud-only-IR mode, effective VIS/IR opacities)
    from `activeLayers` + solar elevation.
  - `computeCloudOnlyIrRgba()` — the VIS/RGB cloud-detection-mask-over-IR pixel
    algorithm, shared between the live per-tile canvas renderer and the
    per-frame export renderer.
  - `getHdEnhancementProfile()` / `HD_ENHANCEMENT_PROFILES` — the
    sharpen/contrast/saturation multipliers per HD-enhancement preset, used by
    both the live CSS-filter preview (`DualMapViewer.tsx`) and the actual
    canvas enhancement algorithm (`export/hdEnhancement.ts`).
  - `computeLayerFilterValues()` — RGB saturation and brightness and the VIS
    values blended over RGB, with their ceilings, for the map and the export.
    `isHdEnhancementActive()` says where HD enhancement applies (RGB+VIS only)
    and `computeHdPreviewBoost()` gives the map's CSS approximation of it.
  - `BaseProduct` — what the user picks the map to be built from:
    `composite` (the RGB/VIS/IR buttons and their 7 combinations) or a
    product shown on its own, today `fog`. GeoColour was one until it
    duplicated RGB by day: it is now only a `DrawnProduct`, drawn in place of
    something else, and a link or storage entry naming it reads as the
    composite. The RGB/VIS/IR selection is kept while another product is
    shown, but renderers get `getRenderedLayers()`, which is `NO_LAYERS`
    then. Every rule keyed on a layer (blend, night fallback, HD enhancement,
    which controls show) therefore stands aside by itself;
    `computeLayerBlendState({ baseProduct })` only sets `baseLayer` to the
    product, and takes the drawn one.
  - `getDrawnBaseProduct(product, time, solarElevation)` — fog has images at
    night only (sun below `NIGHT_ELEVATION` at the map centre, the night
    fallback's threshold), never from 10:00 to 13:50 UTC and not before
    `FOG_PRODUCT.archiveStart`; GeoServer answers those times with an error
    or a neighbouring image. Fog then stays selected and GeoColour is drawn:
    the map (from `displayedTime`), each export and animation frame and the
    freshness probe all read this, and `getFogStandInReason` says why for
    the badges. A new standalone product needs its WMS layer, a `baseLayer` value,
    an export kind and a button, not a new boolean: four booleans would make
    the 7 combinations 15. `sanitizeBaseProduct` reads links and storage;
    anything unknown is the composite, and a link without the field (made
    before products existed) shows the composite whatever the browser
    remembers.
  - `getNightFallbackBase()` — what stands in at night (below 1.5°) for a
    composite with RGB or VIS: GeoColour without IR, raw IR with it, since
    selecting IR asks to see it. `computeLayerBlendState` exposes it as
    `nightFallbackBase`; key night rules on that field, not on
    `baseLayer === 'ir'`, which no longer means "night fallback".
  - `OVERLAYS` — layers drawn over any base, today `precipitation`
    (`h40b`) and `lightning` (`li_afa`), keyed in drawing order.
    One entry per overlay: its WMS layer and its first published time. A
    new overlay is one more entry plus its texts and legend, not a new code
    path. `getDrawnOverlays(overlays, time)` is what the map, the export,
    each animation frame and the freshness probe draw: an overlay is left
    out before its `archiveStart`, because the time dimension would answer
    with its first image instead. `sanitizeOverlays` reads links and storage;
    a link without the field means none, like `baseProduct`.
    Each entry also has a `defaultOpacity`, below 1 for rain, whose lightest
    class is opaque and would hide the clouds it falls from.
    `sanitizeOverlayOpacity` reads the per-overlay opacities from links and
    storage through `clampAdjustment('overlayOpacity')` (0.1 to 1), with the
    default for any missing value; the map's `setOpacity` and the export's
    `globalAlpha` use the same number. `sanitizeOverlayBlend` does the same
    for the blend (`normal` or `multiply`, `normal` when unknown): the map's
    `mix-blend-mode` and the export's `globalCompositeOperation`.
  - `RAIN_CLASSES`, `sanitizeRainMinimum`, `buildRainSld`,
    `getOverlayWmsParams`: the rain threshold. The classes and colours are
    EUMETSAT's own (`h40b` style, read with WMS GetStyles). The threshold is
    always the start of a class (`RAIN_MINIMUM_STEPS`), 2 mm/h by default,
    clamped by `clampAdjustment('rainMinimum')`. `buildRainSld` writes the
    style with the classes below it transparent, sent as `sld_body` by both
    the map and the export, so EUMETSAT draws the image and both get the
    same pixels. A link without the field is read as 0, every class, which
    is what it showed when it was made; storage without it gets the default.
  - `themedClass(isLight, lightClasses, darkClasses)` — the light/dark class
    picker used everywhere instead of inline `isLight ? '...' : '...'`
    ternaries. Use it for any new two-way theme conditional; three-way
    ternaries (e.g. an active/selected state layered on top of light/dark)
    are left as plain ternaries since wrapping those in `themedClass` doesn't
    reduce complexity.
- **`shareSnapshot.ts`** — no React: the `ShareSnapshot` type (every
  value that fully describes the current view) plus
  `encodeShareSnapshot`/`decodeShareSnapshot` (base64url JSON in the `view`
  URL query param) and `readShareSnapshotFromUrl`. Also owns the small
  `AnimationPreset`/`ThemeMode` literal-union types since `ShareSnapshot`
  needs them and they're otherwise just UI-local unions.
- **`useShareLink.ts`** — owns the share-toast state (auto-dismiss after
  2.2s) and `copyShareLink(snapshot, messages)` (builds the URL from a
  `ShareSnapshot`, writes it to the clipboard, sets the toast). It does not
  assemble the `ShareSnapshot` itself — that still happens in
  `DualMapViewer.tsx`'s `shareCurrentView`, since building it means reading
  ~30 fields of state that live in several different hooks; only the
  clipboard/toast mechanics were worth extracting.
  Errors do not use it: they go to `errorMessage` in `DualMapViewer.tsx` and
  show in `ErrorToast` (`role="alert"`), which stays until dismissed and is
  cleared when the user tries again. Don't use `window.alert`: it blocks the
  page and ignores the theme.
- **The viewer's hooks**, called by `DualMapViewer.tsx` in this order, each
  taking what the previous ones return:
  - `useLatestImageTime.ts` — the newest image, its probes, auto-update and
    "Dernier" (see `temps-et-fraicheur.md`). It runs after `useDualMapLeaflet`,
    which gives it the layers on screen; `currentTime` therefore stays in the
    viewer, since the map needs it first.
  - `usePlaybackSettings.ts` — what the animation panel sets, with the custom
    range in `useCustomAnimationRange.ts`. `animationRange.ts` (no React) turns
    a range into frame times.
  - `usePlayback.ts` — the animation session: frames, cache, playback, file
    download, and `requestPlaybackExit`. The action given to it must be the
    unguarded one (`applyTimeChange`, not `handleTimeChange`): it runs from a
    render where the animation is still on, and would ask again.
  - `useExportModal.ts` — the still export: selection, previews, download.
  - `useGlobalShortcuts.ts` — the one-letter shortcuts.

  `renderSettings` in the viewer is the one list of what the map shows; every
  export and animation gets it through `buildRenderOptions`, whose type
  (`ExportSource`) has no optional field. A new setting that changes the
  pixels goes there, and in `buildPlaybackRenderKey` in `usePlayback.ts`, or a
  closed animation would be replayed without it.
- **`i18n.ts`** — flat FR/EN string dictionaries plus `getTranslator`; no i18n
  framework, just a keyed lookup object.

## State flow

`DualMapViewer.tsx` is the single source of truth: it holds the view (layers,
product, overlays, time, theme, language) and composes the hooks,
derives `ActiveLayers`/`ExportKind` combinations via helpers from
`dualMapViewerShared.ts`, and passes everything down as props to the panel
components and the export functions. There is no global state
library — state lives in this one component tree and localStorage.

## Service worker

`src/serviceWorker.js` keeps the app on the device, so it installs and starts
without network. The build writes it to `dist/sw.js` with the list of files to
keep and a version drawn from their contents (`serviceWorker()` in
`vite.config.ts`); the dev server has none.

- **Never the imagery**: requests to EUMETSAT are left alone, and borders and
  departments (2 MB) are not kept either.
- **The page comes from the network first** (3 s, then the kept copy), so a
  deployment shows on the next load. There is no `skipWaiting`: the previous
  version's files go once all its tabs are closed.
- Cache names keep their `mtg-rgb-hd-app-` prefix: every project of the same
  github.io account shares one cache storage.
- **Removing it** takes a deployment of a `sw.js` that deletes those caches and
  calls `registration.unregister()`. Deleting the file alone leaves it running
  in browsers that have it.
- In the e2e tests it is blocked, since its requests escape `page.route`;
  `e2e/pwa.spec.ts` turns it back on.

## Path alias

`@/*` resolves to the repo root (configured in both `tsconfig.json` and
`vite.config.ts`) — e.g. `@/src/components/...`.
