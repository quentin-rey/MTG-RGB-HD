# Export and animation

## Modules

- **`dualMapExport.ts`** — the export's public API, re-exported from
  `export/`: `renderFrames.ts` (frames, stills, previews, animation frames),
  `wmsImage.ts` (loading with retries, failure diagnosis; the URLs come from
  `wmsUrl.ts`, shared with the map),
  `exportOverlay.ts` (badges and watermark), `hdEnhancement.ts`,
  `encodeGif.ts` and `encodeWebm.ts`. Loaded on demand, as its own chunk
  (`loadExport` in `DualMapViewer.tsx`), and fetched ahead once the map has
  drawn: import only types from it, and take the error messages from
  `exportErrors.ts`, or it goes back into the main bundle. A canvas-based
  export pipeline,
  independent of the live Leaflet maps. Builds WMS image requests directly
  (`buildWmsUrl`), composites layers on `<canvas>`, applies the HD-enhancement
  algorithm (`applyHdEnhancement`: sharpen/local-contrast/highlight-shadow
  protection/noise reduction), draws overlay watermarks/info badges (the watermark adds
  Natural Earth and IGN when borders, cities or departments are drawn), and exposes
  `downloadSatellitePack` (PNG/JPEG stills — a single file directly via
  file-saver if exactly one kind is selected, otherwise a ZIP via JSZip),
  `generateExportPreviews` (same pipeline at a small `maxDimension`, returning
  object URLs for the download modal's thumbnails — real output, not a
  hand-drawn approximation, so what you see is what you get; they are revoked
  as soon as the modal closes, however it closes, and previews that arrive
  after it closed are revoked at once), and
  `exportAnimationGif` (multi-frame GIF via `gifenc`, with palette
  per-frame/global and configurable dithering), and `exportAnimationWebm`
  (the same animation as a WebM video). Both `downloadSatellitePack`
  and `exportAnimationGif` take an optional `maxDimension` (still exports
  default to the caller-chosen resolution; there's no fixed 4096 anymore) and
  an `onProgress(0-100)` callback — for stills this is phase-weighted (25%
  after the WMS images load, 45% after the composite canvases + overlay are
  built, 45→90% spread across each selected file's blob encoding, the last
  10% during `zip.generateAsync`'s own progress callback when zipping).
  `exportAnimationGif` and `exportAnimationWebm` share their frame-rendering
  step (`renderAnimationFrameBlobs`, 0-45% progress): one still per
  `frameTimes` entry through the exact same WMS-fetch pipeline as a single
  still export. This is unlike a live capture (a
  `requestAnimationFrame` loop redrawing already-loaded maps in real
  time) — here each animation frame needs its own round-trip to the WMS
  endpoint, so there's nothing to capture live; a video export is a fixed
  sequence of pre-rendered stills replayed into a `<canvas>` at `fps` and
  captured via `MediaRecorder`/`canvas.captureStream()` (45-100% progress).
  Don't bring a real-time capture pattern here without accounting
  for that difference. `exportAnimationWebm` renders its frames as opaque
  JPEG (`imageFormat: 'jpeg'`, unlike the GIF export's default PNG) since
  VP8/VP9 has no alpha channel — a transparent PNG frame (e.g. panned past
  WMS coverage) would let the previous frame's pixels show through at the
  edges instead of a clean opaque background. It throws `'webm-unsupported'`
  if the browser has no WebM `MediaRecorder` support at all (some Safari
  versions) — `DualMapViewer.tsx`'s `exportWebm` catches that specific
  message to show a dedicated "not supported" alert instead of the generic
  export-failed one.
  The RGB+VIS ("hd" kind, badge/filename now say "RGB+VIS" without "HD" unless
  `hdEnhanceEnabled` is actually on — `getExportBadge`/`getExportFileBaseName`
  in `dualMapViewerShared.ts` are the single source for that naming, used by
  both the export pipeline and the download modal's filename preview so they
  can't disagree; both are given `isHdEnhancementActive()`, true in RGB+VIS
  alone, so a three-layer pack's RGB+VIS file is no longer enhanced) builder
  takes its filter values from `computeLayerFilterValues()` and its dusk
  dimming and VIS opacity from its own kind's blend (`kindBlendFor('hd')`, not
  the active layers'), and applies them to the **raw** WMS images (`rgbRawCanvas`/
  `visRawCanvas`/`irTempCanvas`), not to `rgbTempCanvas`/`visTempCanvas` (which
  already have the plain user-slider filter baked in for the standalone
  'rgb'/'vis' exports) — re-filtering an already-filtered canvas silently
  squares the saturation/contrast boost, which is what made RGB+VIS exports
  render visibly darker than the live view for the same slider settings (a
  real, shipped bug). `RGB_VIS_FUSION` and the day/night
  `rgbVisOnlyNightBrightness` factor are computed once in
  `computeLayerBlendState()` and consumed by both the live CSS-filter renderer
  and this export builder for exactly this reason — don't reintroduce
  file-local copies of these constants, they drift.
- **`canvasFilter.ts`** — `drawFiltered()`, the only place allowed to set
  `context.filter`. Safari ignores that property without any error, so every
  export and animation frame used to come out there with the raw pixels, whatever
  the sliders said. Support is detected by reading back a filtered pixel, once
  (`'filter' in context` lies as soon as something has assigned it). Browsers that
  support it keep the native path; the others compute the same filter string on
  the pixels. The fallback clamps between two functions and truncates
  `brightness`/`contrast` because Chrome does. A new filter function must be added
  to `parseFilter`, which throws on unknown ones, and checked in WebKit: Chrome
  never runs the fallback. To exercise it in Chrome, replace the `filter` property
  of `CanvasRenderingContext2D.prototype` with a no-op accessor before the page
  loads.

## In-app animation

`TimeDock`'s animation panel is the only route to a GIF or a WebM. It plays
**pre-rendered frames** — the same `renderAnimationFrameBlobs` the exports use —
as an `<img>` overlay above the map, not Leaflet tiles: `setParams` drops the
whole grid on every time change, which measured at 58% of playback time showing
a blank map. The rendered blobs stay cached after the animation is closed
(`playbackCacheRef`, keyed on everything a frame's pixels depend on plus the
range *selection*, not the resolved frame list — issue #91; it also keeps the
skipped-slot count), so reopening or downloading costs no render at all — both
`exportAnimationGif` and `exportAnimationWebm` take an optional `frameBlobs`
for exactly that. If you add a new encoder, give it the same parameter, or the
download silently re-fetches every frame.

**MTG does not publish every ten-minute slot.** GeoServer answers a request for
a missing one with HTTP **200** and a `ServiceExceptionReport` XML body, which
an `<img>` can only report as a generic error — so `loadImage` diagnoses the
failure (`diagnoseImageFailure`) and throws `WMS_TIME_UNAVAILABLE`, which
`renderAnimationFrameBlobs` treats as "drop this frame and carry on". Aborting
instead is what made a 12h animation fail outright around frame 18 of 73 while
a 3h one always worked. The caller must filter its own frame list by
`onSkippedFrames` or the timestamps drift off the images.

Anything that would end a running animation goes through `requestPlaybackExit`
— the time slider, the date field, the arrow keys, "Dernier"/`L`, and turning
auto-update back on. A guard that only covered pans and zooms made the rule
impossible to remember. Window key listeners (the shortcuts in
`DualMapViewer.tsx`, the arrows in `TimeDock`) read their actions from a
latest-ref at keypress time: a listener that captured a callback from before
the animation started is how the first arrow press used to slip past the guard.

While frames are on screen the map controls are locked: `Map2ControlBar` is
`inert`, and the `F`, `R` and `S` shortcuts are refused with a toast (`F` used
to close the animation silently by changing the layer set). Starting an
animation suspends auto-update and the falling edge of `isPlaybackBusy` gives
it back, whatever ended the session.

**A standalone product exports as its own kind.** Under fog the only kind is
`fog`: the published image drawn as is, with the fire layer and the overlays on
top like any other kind (`getExportKindProduct`). Where fog has no image at the
frame's time (`getDrawnBaseProduct`), the file shows GeoColour, keeps the `FOG_`
name and carries a third badge saying why ("SOLEIL AU-DESSUS DE L'HORIZON" or
"PAS D'IMAGE BROUILLARD", then "AFFICHÉ EN GEOCOLOUR"); fog is never requested
then. The animation renders the same kind, with compact sources, and switches
frame by frame.

**Overlays are drawn over every kind, at their map opacity and blend.** Rain,
then lightning, are drawn straight onto each kind's picture, after the fire
hotspots (`overlayCanvas`) and before the borders and cities (`bordersCanvas`),
the map's order. They cannot go into a shared canvas any more: `multiply` needs
the imagery under it. Each is drawn with `globalAlpha` set to the opacity of its
map layer (`overlayOpacity`, its default when missing) and
`globalCompositeOperation` set to its blend (`overlayBlend`: `multiply`, or
`source-over` for `normal`), both reset afterwards. That is the formula the
browser applies to the map layer's `opacity` and `mix-blend-mode`, so the e2e
test checks map and export against the same expected colour. Each overlay adds
its name to the layer badge (`+PLUIE` / `+RAIN`, `+FOUDRE` / `+LIGHTNING`). Each
is always fetched as a transparent PNG, compact sources or not, and with the
same extra WMS parameters as the map (`getOverlayWmsParams`): for rain, the
threshold style as `sld_body`, so EUMETSAT draws the same classes for both. Each frame
decides with its own time (`getDrawnOverlays`), so an animation crossing the
layer's first image only draws it from there. An overlay that fails to load
costs the overlay, not the frame: the badge then leaves it out.

**At night, the export window ticks only the composite on the map.** Every
kind but IR is then rendered as its stand-in (see below), so a pack of all of
them repeated the same picture. `getDefaultExportKinds` ticks every
available kind by day, and only the composite of the active layers at night
(`ir` for RGB+IR, which has no composite kind). The user can still tick the
others.

**The export renderer must render every kind the way the live map renders
that kind's layer set, night included.** Below 1.5° of solar elevation a
layer set with RGB or VIS gets a stand-in (`nightFallbackBase`): GeoColour
where IR is not selected, drawn as published with nothing over it; raw,
unfiltered IR where it is, with VIS `screen`-blended over it (#71). The dusk
ramps of #69 apply to the cloud-only modes, which all have IR, so they never
meet GeoColour. `renderSatelliteFrames` decides this per kind (`kindBlendFor`,
`isNightFallbackKind`, `buildNightFallbackCanvas`), so a pack can mix both
stand-ins and an animation switches frame by frame at dusk. Those fixes had
once been made in the live view only, and the animation went near-black at
night. A kind rendered as a stand-in gets a "Soleil sous l'horizon · Affiché en
GeoColour" (or "en IR 10.5") badge and keeps its own file name. Any change to
live blending must be mirrored there.

**Source formats.** The animation frames and the export previews fetch RGB and
VIS with `compactSources`, as `image/vnd.jpeg-png`: GeoServer answers JPEG
where the image is opaque and PNG where it has transparency, so the edge of
the disc keeps its alpha. An RGB tile measured 137 KB in PNG and 13 KB this
way. The still export keeps `image/png`, so "PNG (sans perte)" stays lossless;
IR is a palette image and the fire layer is thresholded, so both stay PNG
everywhere. Checked on a real RGB+VIS+IR export at 1920 px: 39 dB PSNR
against the PNG sources, no pixel off by more than 24/255, and the same
cloud mask. `e2e/formats.spec.ts` checks the format of each request.

**Frames in flight.** `renderAnimationFrameBlobs` renders three frames at a
time when a frame needs two layers, two when it needs more, so a frame never
puts the page past the browser's eight requests per host. Measured against
the real server (RGB+VIS, 1280 px): a 3 h animation went from 52-60 s to
16-24 s, a 12 h one from 205 s to 85 s, with the rate limit's delays absorbed
by the image retries. Frames finish out of order and are put back in time
order, skipped slots included; `e2e/animation.spec.ts` checks it with one grey
per time and random delays.
