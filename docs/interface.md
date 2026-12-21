# Interface

## Modules

- **`useImageAdjustments.ts`** — all image-adjustment state (VIS
  brightness/contrast, RGB saturation, HD-enhancement parameters and presets,
  sandwich/HD opacity, IR style, night auto-reduce), each field persisted to
  `localStorage` under its own `STORAGE_KEYS` entry, with `resetAdjustments`
  / `resetHdEnhancement` helpers. The overlay opacities live in
  `DualMapViewer.tsx` (one record, not one number each); its own
  `resetAdjustments` wraps the hook's and puts them back to their defaults.
- **`useViewerPanelsState.ts`** — generic open/close + click-outside/Escape
  handling for the six modal/panel surfaces (adjustments, export,
  overlays, help, info, header overflow menu).
- **`panels/`** — presentational components for those panels, one file per
  panel or group: `TimeDock.tsx`, `AdjustmentsPanel.tsx`, `OverlaysPanel.tsx`
  (with the overlay legends), `InfoModal.tsx`, `ExportModal.tsx` (still
  images only since issue #78 — GIF and WebM moved to `TimeDock`'s animation
  panel, which owns the range, quality, speed, boomerang, transport and the
  two download buttons), `PlaybackExitModal.tsx`, `HelpModal.tsx`,
  `HeaderMenus.tsx` (`HeaderInfoButton`, `HeaderOverflowButton`,
  `HeaderOverflowMenu`), `MapControls.tsx` (`Map2ControlBar`, which opens the
  adjustments and overlays panels, `ZoomControl`, `Map2TitleBadge`,
  `ImageryUnavailableBanner`, `ErrorToast`), and `modal.ts` (`useModalDialog`,
  `UiTheme`). Panels import from `modal.ts`, never from each other, except the
  control bar opening its two panels. Pure props-in, callbacks-out — no state
  of their own beyond local UI concerns.
  Two different panel shapes coexist on purpose:
  - **Centered `fixed inset-0` modals** (Info/Help/Export/FireHotspot/
    HeaderOverflow): a small always-visible trigger button plus a separate
    overlay component rendered at `DualMapViewer.tsx`'s root (not nested
    inside the trigger's own subtree), with the panel's ref (from
    `useViewerPanelsState.ts`) on the inner card only. Use this for anything
    that doesn't need the map visible behind it. The trigger's `onClick`
    must only ever *open* the panel (`() => setIsOpen(true)`), never toggle
    it — a toggle would race the ref-based click-outside handler in
    `useViewerPanelsState.ts` (mousedown closes it before the click handler
    re-opens it, since the button sits outside the modal's ref).
  - Every control inside `AdjustmentsPanel` must be gated on exactly the
    `activeLayers` combination(s) it has a visible effect for — check which
    CSS class (in `useDualMapLeaflet.ts`'s `createSecondaryBaseLayer`/
    `createVisOverlayLayer`) or `computeLayerBlendState()` branch actually
    consumes the control's value before adding it ungated. Two sliders
    (VIS contrast/brightness) used to render unconditionally and had zero
    effect whenever `activeLayers.vis` was false (IR-only, RGB-only,
    RGB+IR) — they're now wrapped in `{activeLayers.vis && (...)}` like
    everything else in the panel. The 7 valid combinations (RGB, VIS, IR,
    RGB+VIS, RGB+IR, VIS+IR, RGB+VIS+IR — at least one layer is always on)
    are worth re-checking by hand against the panel whenever a control is
    added or its condition changed.
  - **`AdjustmentsPanel`** is the one exception, and is deliberately *not* a
    centered modal: it's a dropdown anchored to its own gear button (ref
    wraps button + dropdown together, `onClick` is a real toggle), with the
    map left fully visible on both sides — the sliders inside it need to be
    tunable while watching their effect on the live tiles in real time,
    which a full-screen backdrop would defeat. This used to be a centered
    modal like the others; it was reverted because obscuring the map made
    it useless for that purpose. Don't convert it back without checking
    that requirement first. See "Mobile layout gotchas" below for how its
    positioning avoids the containing-block bug an anchored dropdown is
    normally prone to.
  - **`ExportModal`**'s per-kind thumbnails are `object URL`s from
    `generateExportPreviews` (real blobs, not `<canvas>` elements left in the
    DOM), owned by `DualMapViewer.tsx`'s `previewImages` state. They're
    regenerated (and the previous batch revoked via `URL.revokeObjectURL`)
    every time the modal opens (`openExportModal` → `loadDownloadPreviews`),
    and revoked again on close (`closeExportModal`) — don't add a preview
    without revoking the one it replaces, or the blobs leak for the rest of
    the session.

- **`ErrorToast`** — export, animation and range errors. Fixed at the top,
  above every modal (`z-[620]`), `role="alert"`, and it stays until the
  user closes it or tries again; `window.alert` used to block the page. On
  small screens it sits over the header (`top-3`) so it leaves the export
  window readable. Its `data-testid="app-error"` is what
  `scripts/export-composite.ts` watches for: keep it.

- **The FOG button** (`Map2ControlBar`) is exclusive: it shows fog alone and
  turns RGB, VIS and IR off on screen. A layer button leaves it for the
  composite with that one layer on, since all three looked off.
  `AdjustmentsPanel` gets the rendered layers (`NO_LAYERS` under fog), so
  only the map options remain: nothing for RGB, VIS, IR or HD acts on a
  published product. While fog has no image the title badge says "Jour :
  affiché en GeoColour" or "Pas d'image brouillard à cette heure : affiché en
  GeoColour". There is no GEO button any more: GeoColour duplicated RGB by
  day and comes in by itself at night. At 375 px, FOG takes the bar's last
  free slot: a further product needs a menu.

- **The overlays button** (`OverlaysPanel`, "Calques") holds everything laid
  over the imagery: the fire hotspots and each entry of `OVERLAYS`
  (rain, lightning). One button whatever their number: at 375 px the bar has room
  for one more button, not one per overlay. It turns blue while anything is
  drawn, with one dot per overlay on (orange for fires, green for rain,
  yellow for lightning). In the panel, fires keep their thresholds; an overlay ticked
  shows its legend, redrawn from EUMETSAT's scale so the colours read the
  same, in French and English, an opacity slider ("Opacité (Pluie)" for
  screen readers) and a blend switch, "Normale" or "Produit" (multiply, which
  keeps the cloud texture visible under the colours). Rain starts at 60 %: its
  palest class is opaque and would hide the clouds under it. Lightning starts
  at 100 %. Rain alone has a threshold slider ("Seuil"), one step per class:
  "Tout", then "≥ 2 mm/h" and up. It starts at 2 mm/h, which hides the palest
  class; the legend greys out the classes it hides. Lightning has none: its
  image is coloured on the server along a continuous ramp, with no class to
  hide. The R key resets opacity, blend and threshold with the other adjustments. Before its first image the box is disabled and
  says from when data exist. A new overlay adds a section here, not a button.

- **Adjustments at night.** When GeoColour stands in (`nightFallbackBase ===
  'geocolour'`: RGB, VIS or RGB+VIS with the sun below 1.5° at the map
  centre), `Map2ControlBar` hands `AdjustmentsPanel` `NO_LAYERS`: no RGB, VIS
  or HD control acts on a published image. One line says why and that they
  come back at sunrise; the values are kept. With IR, VIS still lies over the
  raw IR base and keeps its controls.

- **The night badge** under the title says which stand-in the map shows once
  the sun is down: "Nuit : affiché en GeoColour" without IR, "Nuit : affiché en
  IR 10.5" with it (`Map2TitleBadge`, from `nightFallbackBase`). The export
  window's hint follows the ticked kinds, and names both when a pack mixes them.

## Mobile layout gotchas

The time dock (`TimeDock`) sits 20 px above the bottom below `sm:`, 12 px
above: at 96 vw it spans the corner where Leaflet puts the EUMETSAT
attribution (17 px high), and would cover its top. An e2e test checks it at
375 px, with the actions shown and hidden.

The header (`DualMapViewer.tsx`) wraps onto multiple rows below `sm:` — it
relies on `flex-wrap` at both the outer header row and the inner button-group
level, with the button group forced to `w-full` on mobile so its own
`flex-wrap` has a width to wrap against. Don't reintroduce `shrink-0` alone on
that group without `flex-wrap` actually being able to trigger, or controls
silently overflow off-screen on narrow phones (this happened before: the
Animation/Download buttons were unreachable on iPhone).

`AdjustmentsPanel`'s and `OverlaysPanel`'s dropdowns have no positioned
wrapper of their own: they resolve against `Map2ControlBar`'s shared
`relative` row, so their `right-0` is the row's right edge whatever the button
order. Sizing them with `left-*`/`right-*` both set breaks on mobile, because
those resolve against a container much narrower than the viewport (this
happened before, and also made it overlap the title badge above it) — use a `vw`-based width (viewport-relative, immune to the
wrapper) anchored from a single `right-0`/`left-0` edge instead, which is
what its current classes do (`right-0` + `w-[calc(100vw-2rem)]` on mobile,
a fixed `sm:w-[22rem]` on desktop). Its mobile `top`/`max-h` values are
tuned against the map container's own coordinate space (it lives inside
`Map2ControlBar`, which is positioned `absolute top-4 right-4` inside the
map, not the header) so header height changes don't affect it. This is
deliberately still an anchored dropdown rather than the centered-modal
pattern used elsewhere (see the module-split note above) — don't convert
it to `fixed inset-0` again without checking that the map stays visible
behind it.

On mobile (`<sm`), the header's language switch, theme switch, and
Help/Info buttons are hidden (`hidden sm:flex`) and replaced by a single
`HeaderOverflowButton` (a wrench icon) that opens `HeaderOverflowMenu`, a
centered modal with the same controls — this is what keeps the mobile header
down to two rows (logo+wrench / Share+Animation+Download) instead of three.
Desktop (`sm:` and up) still renders the switches and `HeaderInfoButton`
inline as before; `HeaderOverflowButton` is `sm:hidden` so both never show
at once. That row is `justify-center` on mobile (`sm:justify-end` on
desktop) so it stays centered under the logo instead of drifting to one
edge once it wraps onto its own line.

Icon-only buttons that are visible on mobile (the wrench, Share/Animation/
Download, the adjustments gear, and inside `HeaderOverflowMenu`) are sized
`w-11 h-11` (44px, Apple's HIG minimum touch target) there, shrinking back
to their original ~36px (`sm:w-8/9 sm:h-8/9`) on desktop where a mouse
doesn't need the extra hit area. `HeaderInfoButton`'s Help/Info buttons stay
at 36px unconditionally since that component only ever renders on desktop
(it's inside the `hidden sm:flex` group above) — don't "fix" those too.

The root container uses `h-dvh` (dynamic viewport height), not `h-screen`
(`100vh`) — `100vh` is taller than the visible area on mobile Safari/Chrome
whenever the address bar is showing, which left a sliver of the document
scrollable and could fight the map's own pinch/pan handling. `overscroll-behavior: none`
on `html, body` (`src/index.css`) backs this up by disabling the
rubber-band/pull-to-refresh gesture the OS would otherwise try to apply to
that sliver. Leaflet itself already sets the correct `touch-action` on the
map container via its own CSS (`leaflet-touch-drag`/`leaflet-touch-zoom`),
so there was nothing to change there.

The "Images indisponibles" banner (`ImageryUnavailableBanner`) takes the
loading indicator's place at the top of the map on desktop, but is centred
vertically below `sm:`: at the top it covered the layer and zoom buttons,
and unlike the indicator it takes clicks ("Réessayer").

## Accessibility

- **Modal windows** (A11Y-04): Info, Help, Export, More options and the
  leave-the-animation confirmation are `role="dialog"` with `aria-modal` and
  `aria-labelledby` on their title. `useModalDialog` (`panels/modal.ts`)
  makes the rest of the page `inert` while one is open, sibling by sibling
  from the panel up to `<body>`, moves focus into it, keeps Tab inside, and
  gives focus back to where it was on close. Not a native `<dialog>`: its top
  layer would make the error banner inert, and a failed export shows that
  banner while its window stays open. Anything that must stay usable over a
  window carries `data-modal-exempt` (the error banner, the share toast). Tab
  is handled by hand, wrapping around: Safari's Tab skips buttons by default,
  which left windows made of buttons with nothing to tab to. More options,
  shown below `sm` only, closes if the window widens past it. While a modal
  window is open, the single-key shortcuts and the dock's arrows do nothing
  (`I` and `?` only close their own window): they would act on the inert page,
  or open a second window whose closing would hand the page back under the
  first. The anchored
  menus (`AdjustmentsPanel`, `OverlaysPanel`) are not modal (rule 10).

- **Shortcuts** (A11Y-08, WCAG 2.1.4): every single-key shortcut, `?` and
  Shift+S included, can be turned off from the Help window. The choice is the
  reader's (`mtg_shortcuts_enabled`), saved when ticked and never read from a
  link. The arrows are not character keys and stay on.
- **Arrows on the map** (A11Y-12): `TimeDock` listens in the capture phase so
  Leaflet does not swallow the arrows, except when the map container itself has
  the focus: then all four pan the map.
- **Reduced motion** (A11Y-11): `src/index.css` cuts transitions and CSS
  animations, loading spinners aside, and the map is created without zoom, fade
  and inertia animations. Read once when the map is built.
- **Touch targets** (A11Y-07, WCAG 2.5.8): below `sm`, an unlayered rule in
  `src/index.css` gives every button and select 24 px, every checkbox row
  32 px, and every slider a 24 px touch area around its thin track
  (`padding` + `background-clip: content-box`). Selects are drawn with
  `appearance: none` and their own arrow there: WebKit draws a native select at
  22 px whatever its height. An e2e test measures every control at 375 px.

## Styling

Tailwind CSS v4 via the `@tailwindcss/vite` plugin (no `tailwind.config.js` —
config lives in `vite.config.ts` / CSS). Icons from `lucide-react`.

Per-render tile-filter values (VIS brightness/contrast, RGB saturation, HD
preview boosts) are passed to the tile CSS as **CSS custom properties** set
on the root `<div>`'s `style` attribute in `DualMapViewer.tsx`
(`dynamicTileStyleVars`), referenced via `var(--mtg-*)` from a module-level,
identity-stable `DYNAMIC_TILE_STYLES` string. Don't inline the numeric values
back into that template string — rebuilding a new `<style>` text blob on
every slider tick forces the browser to re-parse the whole stylesheet.

Every one of these effective values that feeds a `filter:`/`mix-blend-mode`
CSS property (`rgbLayerEffectiveSaturationWithHd`, `rgbLayerEffectiveBrightness`,
`visHdLegacyBrightness`, `visHdLegacyContrast`) must have an upper `Math.min`
clamp, not just a lower one. `rgbLayerEffectiveSaturationWithHd` is computed
by multiplying the user's saturation slider (up to 2.0) by a fixed 1.45x
"legacy fusion" boost that's always on in RGB+VIS-only mode, plus HD
enhancement factors — with no ceiling this reached ~1.96 at a saturation
slider setting that's otherwise unremarkable (135%), and Safari/WebKit's
filter pipeline (which color-manages `saturate()` against the display's
gamut, e.g. wide-gamut P3 Macs) clips that harder than Chromium, washing
the RGB+VIS view out to a flat yellow-olive with no visible clouds — a bug
that only reproduced on real Safari, not in Chromium or headless
Playwright WebKit, and only past that value. It's now capped at 1.8. If you
add a new multiplicative boost into any of these effective values, keep it
inside the existing clamp (or add one) rather than assuming the slider's
nominal range bounds the final filter value.

These values and their clamps come from `computeLayerFilterValues()` in
`dualMapViewerShared.ts`, which the export calls too: the export once lacked
the 1.8 ceiling and came out far more saturated than the map past about 124 %
on the slider. The map adds the HD preview multipliers
(`computeHdPreviewBoost()`), only where `isHdEnhancementActive()` holds, that
is in RGB+VIS alone; the HD controls are shown there only. `e2e/parity.spec.ts`
compares a map pixel with the exported one.
