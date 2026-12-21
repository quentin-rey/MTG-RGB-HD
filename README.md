# MTG-RGB-HD

<p align="center">
  <img src="assets/img/cover.jpg" alt="MTG-RGB-HD preview" width="900" />
</p>

**Near-real-time EUMETSAT satellite imagery viewer and export tool**

MTG-RGB-HD is a web application to visualize and export Meteosat Third Generation
(MTG) satellite imagery from EUMETSAT with multi-layer blending. The default view
is centered on France; the map can be freely panned over Europe and Africa.

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Installation & Setup](#installation--setup)
- [Scripted Exports (no UI)](#scripted-exports-no-ui)
- [Usage Guide](#usage-guide)
- [Satellite Data Reference](#satellite-data-reference)
- [Credits & Attribution](#credits--attribution)
- [License](#license)

---

## Features

### Layer Control

- Independent RGB, VIS (0.6 µm), and IR (10.5 µm) toggles across **7
  visualization modes**: RGB, VIS, IR, RGB+VIS (HD), Sandwich (VIS+IR),
  Cloud-only (RGB+IR), and Hybrid (RGB+VIS+IR)
- **GeoColour at night**: once the sun is down at the map centre, RGB, VIS
  and RGB+VIS show EUMETSAT's GeoColour in their place (clouds and city
  lights); combinations with IR keep raw IR
- **Fog** (FOG button): the fog and low clouds RGB (Night Microphysics) shown
  on its own, from 6 June 2025. It has images at night only and never from
  10:00 to 13:50 UTC; meanwhile the map, the export and the animation show
  GeoColour, and say so
- **Overlays button** ("Calques"), one panel for everything laid over the
  imagery, on any base:
  - **Fire hotspots** (Fire Temperature RGB) with live-adjustable detection
    thresholds (opacity, sensitivity, minimum brightness)
  - **Rain** (H SAF H40B, rain rate in mm/h from infrared calibrated by
    microwave passes, from 23 July 2026), with its legend, opacity, blend and
    a threshold that hides light rain (below 2 mm/h by default)
  - **Lightning** (Lightning Imager, flashes per 2 km pixel over 5 minutes,
    from 30 May 2025), with its legend, opacity and blend
  - Blend "Normal" draws a layer as published; "Multiply" keeps the cloud
    texture visible under its colours. The export draws both the same way

### Adjustments & Refinement

A context-aware panel — each control only shows up when it actually affects
the current layer combination:

- VIS contrast/brightness, RGB saturation, IR style, VIS/IR blend weighting
- Algorithmic HD enhancement for RGB+VIS, with 4 presets (Natural, Balanced,
  Punchy, Analyze) plus a fully custom mode
- Automatic night-time VIS attenuation based on real solar elevation
- One-click reset (`R`)

### Geographic Overlays

Country borders, France departments, and city labels — with a
population-aware decluttering pass so dense regions (Benelux, the Rhine-Ruhr
area) stay readable instead of turning into overlapping clutter. Each overlay's
data is downloaded only the first time it is switched on, so a plain visit
loads none of it.

### Export & Download

- **Still images** (PNG/JPEG, up to 4096px) — a genuine WMS re-render at the
  requested resolution, not a browser-side upscale — with live preview
  thumbnails and automatic ZIP bundling for multi-format selections
- **In-app animation playback**: pick a range (3h / 6h / 12h / custom, up to
  73 frames), a render quality and a speed, watch the sequence play over the
  map with an optional boomerang, then download exactly what you just watched
  as a GIF or a WebM — no second render. GIF palette/dithering, final pause
  and WebM quality live in the panel's collapsible **File settings**
- Borders, departments, cities, the fire hotspot, rain and lightning layers,
  and a source watermark are baked directly into every export, at every
  resolution
- Resolution- and timestamp-tagged filenames that always match what you get

### User Experience

- 10-minute UTC time navigation, map position memory across visits, and a
  share button that reopens the exact same view (time, layers, adjustments,
  theme, language) via URL
- **Auto-update**: an optional toggle that follows the newest imagery as it is
  published. It only advances while you are on the latest slot, so scrubbing
  back into the past pauses it rather than dragging you forward, and its
  refreshes are silent — no loading modal interrupting a passive view
- **Freshness cue**: because the app deliberately restores the time you left
  on, an amber "past image" badge shows how far behind the view is whenever
  it isn't the latest available, and doubles as a shortcut back to live
- Every layer on screen is requested at a timestamp verified to exist for all
  of them, so RGB, VIS and IR always show the same instant even when they
  publish at different delays
- **Installable**: the app installs from the browser and starts without
  network. The imagery is never kept, so new images need a connection
- Light/Dark/Auto theme, bilingual FR/EN interface, mobile-responsive layout
- **Keyboard shortcuts**:

  | Key | Action |
  | --- | --- |
  | `←` `→` | ±10 min (Shift: ±30 min, Ctrl/Cmd: ±60 min) |
  | `L` | Jump to latest available time |
  | `A` | Open/close the animation panel |
  | `D` | Open the export modal (still images) |
  | `F` | Toggle fire hotspot overlay |
  | `S` | Toggle adjustments panel |
  | `I` | Toggle info modal |
  | `R` | Reset adjustments |
  | `Shift` + `S` | Copy share link |
  | `?` | Toggle help modal |

  The single-key shortcuts can be turned off in the Help window (`?`). The
  arrow keys stay on; with the map focused, they pan it.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19 + TypeScript (strict mode) |
| **Build** | Vite 8 (Rolldown-based bundler) |
| **Server** | Express (Vite middleware in dev, static files in production) |
| **Maps** | Leaflet (WMS tile layers), driven imperatively — no react-leaflet |
| **Export** | JSZip + file-saver + Canvas API + gifenc (GIF encoding) + WebCodecs (WebM video, MediaRecorder where it is missing) |
| **Styling** | Tailwind CSS v4 (`@tailwindcss/vite`, no config file) |
| **Icons** | Lucide Icons |
| **Scripting** | Playwright (headless-browser-driven exports, see [Scripted Exports](#scripted-exports-no-ui)) |

---

## Installation & Setup

**Prerequisites:**

- Node.js 20.19+ or 22.12+ (required by Vite 8; CI uses 22)
- npm

**Steps:**

```bash
# Clone and install dependencies
git clone https://github.com/quentin-rey/MTG-RGB-HD.git
cd MTG-RGB-HD
npm install

# Development server
npm run dev

# Type checking and lint
npm run lint

# Unit tests (Vitest)
npm test

# Browser tests on the production build, in Chromium and WebKit, with EUMETSAT
# simulated (first time: npx playwright install chromium webkit)
npm run test:e2e

# Production build (client + server bundle) and run
npm run build
npm run start

# Remove build output
npm run clean

# Regenerate the bundled city labels (public/data/cities.json)
npm run data:cities

# Regenerate the bundled borders and departments (public/data/borders.json, departments.json)
npm run data:geo
```

Open [http://localhost:3000/MTG-RGB-HD/](http://localhost:3000/MTG-RGB-HD/) in
your browser. Set `PORT` to use another port.

The dev server only listens on this machine. To reach it from another device on
your network, such as a phone, start it with `HOST=0.0.0.0 npm run dev`.

There is no backend or database: the Express server only serves the app (Vite
middleware in dev, static files in production) — all satellite imagery comes
directly from EUMETSAT's public WMS endpoint, and all state lives client-side
(`localStorage` plus the URL query string for shared links).

### Continuous integration

Every pull request must pass three required checks before it can be merged:

| Check | What it does |
| --- | --- |
| `lint` | `npm run lint`: `tsc --noEmit` (strict type checking), then `oxlint` (React hook dependencies, unused code); then `npm test` |
| `build` | `npm run build`, then boots the built server and verifies it answers with the built page |
| `e2e` | `npm run test:e2e`: the Playwright tests, in Chromium and WebKit |

The `build` check exists because type checking sees none of the bundler's
module resolution, the Vite plugins or the asset pipeline — and because a
server can build cleanly and still die on startup, which has happened here
before. Pushes to `main` additionally deploy to GitHub Pages.

---

## Scripted exports (no UI)

`npm run export:composite` downloads a composite RGB+VIS(+IR) animation (GIF
or WebM) for a given UTC time range without clicking through the app. It
drives a real (headless) browser through the app's animation panel, set up
via the same share-link mechanism as "Copier lien", so it reuses the app's
actual compositing/export pipeline instead of reimplementing it — see [scripts/export-composite.ts](scripts/export-composite.ts).

```bash
npx playwright install chromium   # one-time browser download

npm run export:composite -- \
  --start 2026-08-12T19:00 --end 2026-08-12T22:00 \
  --layers rgb,vis --center 40,-10 --zoom 4 \
  --out eclipse-12aug.gif
```

Run with `--help` for the full option list (layers, format, fps, frame size,
map center/zoom, GIF/WebM quality settings). Note: since it depends on
EUMETSAT's WMS data, it can only export times that have already happened.

### Image quality & file size

By default, RGB+VIS composites can come out with flat, overexposed clouds:
the RGB+VIS blend applies a fixed +20% brightness/contrast boost to the VIS
layer before any other setting, which clips cloud tops toward pure white.
`--hd-enhance` turns on the app's own HD enhancement pipeline (same
`highlightProtection` control as the "Adjustments" panel) to pull that back
down and reveal texture — but it needs a less-clipped starting point to have
something to recover, so pair it with lower `--vis-brightness`/
`--vis-contrast`:

```bash
npm run export:composite -- \
  --start 2026-08-10T08:00 --end 2026-08-10T12:00 \
  --layers rgb,vis --center 46.6,1.9 --zoom 6 \
  --hd-enhance --hd-preset natural \
  --vis-brightness 0.85 --vis-contrast 1.0 \
  --size 960 \
  --out france.gif
```

The `--hd-preset analyze` preset looks like the obvious choice for "more
detail" but is too aggressive in practice — it over-sharpens and introduces
colored fringing at cloud edges without actually recovering texture, since
the real problem is upstream clipping, not a lack of sharpening. `natural`
(gentler, higher highlight-protection ratio) combined with a lower
`--vis-brightness`/`--vis-contrast` is the better starting point; all
individual HD sliders (`--hd-strength`, `--hd-highlight-protection`,
`--hd-shadow-protection`, `--hd-local-contrast`, `--hd-sharpen`,
`--hd-saturation-adjust`, `--hd-noise-reduction`, `--hd-radius`) and
`--rgb-saturation` are also exposed for fine-tuning beyond the presets.

For file size, prefer lowering `--size` over `--gif-colors`:
on a 25-frame test clip, 1280px→960px cut the file by ~40% with no visible
quality loss, while 128→64 colors only saved ~23% and introduced visible
banding on smooth gradients (terrain, ocean). `--gif-dither` trades the
opposite way — it can reduce banding at a low color count, but adds noise
that *increases* file size, so it's not a size-reduction lever.

---

## Usage Guide

1. **Select Date & Time**: Use the UTC time dock at the bottom of the map to
   choose your observation time (10-minute increments), or hit "Dernier" /
   `L` to jump to the newest available image. Turn on "Auto" there to keep
   following new imagery as it is published
2. **Enable Layers**: Toggle RGB, VIS, and/or IR from the control bar
3. **Fine-tune**: Click "Adjustments" to access layer-specific controls
   (contrast, brightness, saturation, etc.)
4. **Add Overlays**: Enable borders, departments, and cities from the Adjustments
   panel
5. **Spot fires and storms**: Click the overlays button ("Calques") to switch
   on fire hotspots, rain or lightning, and tune the fire opacity/sensitivity/
   brightness thresholds live against the current view
6. **Export a still**: Click "Export" to open the export modal. You preview
   each available format as a thumbnail, pick a file format (PNG/JPEG) and
   resolution, then export — a single file if one format is selected, a ZIP
   if several are
7. **Animate**: Click the film button in the time dock (or press `A`) to open
   the animation panel. Choose a range and quality, launch it, and the
   sequence plays over the map; the GIF and WEBM buttons then write the
   frames already in memory straight to a file

---

## Satellite Data Reference

### Bands Provided by MTG

| Band | Wavelength | Use Case | Resolution |
| --- | --- | --- | --- |
| **RGB True Color** | Visible spectrum (0.44–0.64 µm) | Natural color visualization | ~1 km |
| **VIS 0.6 µm** | 0.64 µm | Cloud detection, daytime detail | ~0.5 km (HRFI) |
| **IR 10.5 µm** | 10.5 µm | Cloud-top temperature, night analysis | ~1 km (HRFI) |
| **Fire Temperature RGB** | 3.8 / 2.2 / 1.6 µm composite | Wildfire detection and intensity | ~0.5 km |

### Other EUMETSAT Products

| Product | Use Case | Available |
| --- | --- | --- |
| **GeoColour** | Night stand-in for RGB, VIS and RGB+VIS: clouds and city lights | Shown by itself at night, and when fog has no image |
| **Fog** (Night Microphysics RGB) | Fog and low clouds | From 6 June 2025, at night, never from 10:00 to 13:50 UTC |
| **Rain** (H SAF H40B) | Rain rate in mm/h, from infrared and microwave passes | From 23 July 2026 |
| **Lightning** (Lightning Imager) | Flashes per 2 km pixel over 5 minutes | From 30 May 2025 |

For technical documentation, see:

- [EUMETSAT Meteosat Third Generation](https://www.eumetsat.int/meteosat-third-generation)
- [EUMETSAT User Portal](https://user.eumetsat.int/)
- [MTG FCI Level 1C Data Guide](https://user.eumetsat.int/resources/user-guides/mtg-fci-level-1c-data-guide)

---

## Credits & Attribution

**Project Author:** [Quentin Rey](https://github.com/quentin-rey)

**Data Source:**

- Satellite Imagery: [EUMETSAT](https://www.eumetsat.int/) / Meteosat Third
  Generation (MTG)
- WMS Service: EUMETSAT Geoserver (view.eumetsat.int/geoserver/ows)

**Map Layers:**

- Borders and coastline: [Natural Earth](https://www.naturalearthdata.com/)
  1:10m (public domain) via
  [natural-earth-vector](https://github.com/nvkelso/natural-earth-vector),
  simplified and bundled in `public/data/borders.json` by
  [scripts/build-geo.ts](scripts/build-geo.ts)
- France departments: [IGN ADMIN EXPRESS](https://geoservices.ign.fr/adminexpress)
  COG CARTO PE, 2026 edition,
  [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/),
  bundled in `public/data/departments.json` by the same script
- Each source is credited in the map's attribution while its layer is shown,
  and in the export's watermark when it is drawn
- City labels: [Natural Earth](https://www.naturalearthdata.com/) via
  [natural-earth-vector](https://github.com/nvkelso/natural-earth-vector),
  trimmed and bundled in `public/data/cities.json` by
  [scripts/build-cities.ts](scripts/build-cities.ts)

**Libraries & Tools:**

- Mapping: [Leaflet.js](https://leafletjs.com/)
- Build Tools: [Vite](https://vitejs.dev/)
- UI Components: [Lucide React](https://lucide.dev/)
- Styling: [Tailwind CSS](https://tailwindcss.com/)

---

## License

This project is provided for **educational and informational purposes**.

- **Application Code**: Licensed under [Apache-2.0](LICENSE)
- **EUMETSAT Data**: Satellite imagery usage is subject to
  [EUMETSAT terms of use](https://www.eumetsat.int/about-us/terms-use)
