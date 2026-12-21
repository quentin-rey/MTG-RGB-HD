// Static CSS referencing custom properties set on the root element's `style` attribute
// (`dynamicTileStyleVars` in DualMapViewer.tsx). Keeping this string identity-stable across renders means React
// skips re-parsing the whole stylesheet every time a slider changes a filter value.
export const DYNAMIC_TILE_STYLES = `
  .leaflet-container {
    background-color: #0a0a0a !important;
  }
  .ui-scrollbar {
    scrollbar-width: thin;
  }
  .theme-dark .ui-scrollbar {
    scrollbar-color: rgba(148, 163, 184, 0.55) rgba(255, 255, 255, 0.06);
  }
  .theme-light .ui-scrollbar {
    scrollbar-color: rgba(100, 116, 139, 0.65) rgba(148, 163, 184, 0.2);
  }
  .ui-scrollbar::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }
  .ui-scrollbar::-webkit-scrollbar-track {
    border-radius: 999px;
  }
  .theme-dark .ui-scrollbar::-webkit-scrollbar-track {
    background: rgba(255, 255, 255, 0.06);
  }
  .theme-light .ui-scrollbar::-webkit-scrollbar-track {
    background: rgba(148, 163, 184, 0.2);
  }
  .ui-scrollbar::-webkit-scrollbar-thumb {
    border-radius: 999px;
    border: 2px solid transparent;
    background-clip: content-box;
  }
  .theme-dark .ui-scrollbar::-webkit-scrollbar-thumb {
    background-color: rgba(148, 163, 184, 0.55);
  }
  .theme-light .ui-scrollbar::-webkit-scrollbar-thumb {
    background-color: rgba(100, 116, 139, 0.65);
  }
  .city-label {
    /* No position override here: Leaflet's own .leaflet-marker-icon rule already sets
       position: absolute on this element, which is what makes .city-dot's absolute
       positioning below anchor to it. Setting position: relative here (as a prior version
       of this rule did) overrides that to a different positioned value, which knocks the
       marker out of Leaflet's transform-only placement and into normal document flow —
       markers then stack top-to-bottom by DOM insertion order (roughly, population rank)
       instead of sitting at their true lat/lng, so only the most populous cities (added
       first, near-zero accumulated stack offset) still looked right; every city further
       down the list drifted further from its real position, worse the lower its population
       rank. Confirmed via getBoundingClientRect() vs the marker's own translate3d value:
       the CSS transform was always correct, only the rendered box didn't honor it. */
    color: rgba(255, 255, 255, 0.88);
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9), 0 0 4px rgba(0, 0, 0, 0.65);
    white-space: nowrap;
    pointer-events: none;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    font-weight: 500;
  }
  .city-label-text {
    display: inline-block;
    transform: translate(4px, -2px);
  }
  .city-dot {
    position: absolute;
    left: 0;
    top: 0;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.95);
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.6), 0 0 3px rgba(0, 0, 0, 0.55);
  }
  .city-label-sm { font-size: 10px; opacity: 0.82; }
  .city-label-md { font-size: 11px; opacity: 0.88; }
  .city-label-lg { font-size: 12px; opacity: 0.95; }
  .city-label-sm .city-dot { width: 3px; height: 3px; }
  .city-label-md .city-dot { width: 4px; height: 4px; }
  .city-label-lg .city-dot { width: 5px; height: 5px; }
  /* Every filter below sits on the individual tiles, never on the Leaflet tile container that
     carries the class. A CSS filter makes WebKit render its element into one buffer, and past
     roughly 1750px wide it stops painting: on a 2560px-wide window Safari left the right third of
     the map pure black, tiles loaded and correctly positioned but never drawn (issue #79). Chrome
     and Firefox paint it fine, which is why this only ever showed up on Safari. These filters are
     all pointwise — brightness, contrast, saturate, grayscale — so applying them per tile is
     pixel-identical to applying them to the whole layer. mix-blend-mode stays on the container:
     it has to blend against what is behind the layer, and it is not what triggers the bug. */
  .vis-layer-tiles .leaflet-tile {
    filter: brightness(var(--mtg-vis-brightness)) contrast(var(--mtg-vis-contrast));
  }
  .rgb-layer-tiles .leaflet-tile {
    filter: saturate(var(--mtg-rgb-saturation)) brightness(var(--mtg-rgb-brightness));
  }
  .ir-overlay-layer-tiles {
    mix-blend-mode: color;
  }
  .ir-overlay-layer-tiles .leaflet-tile {
    filter: saturate(1.2) contrast(1.08);
  }
  /* Raw IR crossfaded in underneath the VIS+IR cloud-only composite as dusk approaches (see
     cloudOnlyIrNightFloor), purely so the composite's own mix-blend-mode: color (which takes
     its luminosity from whatever's behind it) has a brighter backdrop to read luminosity from as
     VIS dims — not meant to be seen as color itself. Must stay grayscale: color blend assumes
     a neutral-luminance backdrop (the classic 'tint a B&W photo' use case); feeding it an already
     colored backdrop (this same raw IR image, un-desaturated) made the composite's own hue fight
     the backdrop's hue, producing muddy off-palette greens/reds in thick cloud cores instead of
     the clean blue/cyan/yellow ramp. Brightness-only keeps the composite in charge of hue/sat. */
  .ir-fallback-base-layer-tiles .leaflet-tile {
    filter: grayscale(1) contrast(1.05);
  }
  .ir-cloud-only-layer-tiles {
    mix-blend-mode: color;
  }
  .ir-cloud-only-layer-tiles .leaflet-tile {
    filter: saturate(1.2) contrast(1.08);
  }
  .vis-overlay-layer-tiles {
    mix-blend-mode: soft-light;
  }
  .vis-overlay-layer-tiles .leaflet-tile {
    filter: brightness(var(--mtg-vis-brightness)) contrast(var(--mtg-vis-contrast));
  }
  .vis-overlay-layer-tiles-rgb-hd {
    mix-blend-mode: luminosity;
  }
  .vis-overlay-layer-tiles-rgb-hd .leaflet-tile {
    filter: brightness(var(--mtg-vis-hd-legacy-brightness)) contrast(var(--mtg-vis-hd-legacy-contrast));
  }
  .vis-overlay-layer-tiles-on-ir {
    mix-blend-mode: screen;
  }
  .vis-overlay-layer-tiles-on-ir .leaflet-tile {
    filter: brightness(var(--mtg-vis-brightness)) contrast(var(--mtg-vis-contrast)) saturate(1.05);
  }
  .vis-overlay-layer-tiles-hybrid {
    mix-blend-mode: luminosity;
  }
  .vis-overlay-layer-tiles-hybrid .leaflet-tile {
    filter: brightness(var(--mtg-vis-brightness)) contrast(var(--mtg-vis-contrast));
  }
`;
