export const WMS_URL_DIRECT = 'https://view.eumetsat.int/geoserver/ows';
export const LAYER_VIS = 'mtg_fd:vis06_hrfi';
export const LAYER_RGB = 'mtg_fd:rgb_truecolour';
export const LAYER_IR = 'mtg_fd:ir105_hrfi';
export const LAYER_FIRETEMP = 'mtg_fd:rgb_firetemperature';
/** Colour by day, clouds and city lights by night: one product, no blending. */
export const LAYER_GEOCOLOUR = 'mtg_fd:rgb_geocolour';
export const LAYER_FOG = 'mtg_fd:rgb_fog';
/** Lightning Imager, Accumulated Flash Area: flashes per 2 km pixel over 5 minutes, transparent elsewhere. */
export const LAYER_LIGHTNING = 'mtg_fd:li_afa';
/** Rain rate in mm/h, from FCI infrared calibrated by microwave passes (H SAF H40B), transparent where dry. */
export const LAYER_PRECIPITATION = 'mtg_fd:h40b';
export const IR_STYLES = [
  { id: 'mtg_fd:mtg_fd_ir105_hrfi_style_02', labelKey: 'irStyleRainbow' },
  { id: 'mtg_fd:mtg_fd_ir105_hrfi_style_01', labelKey: 'irStyleMagma' },
  { id: 'mtg_fd:mtg_fd_ir105_hrfi_grayscale', labelKey: 'irStyleGrayscale' },
] as const;
export const DEFAULT_MAP_CENTER: [number, number] = [46.603354, 1.888334];
export const DEFAULT_FRANCE_BOUNDS: [[number, number], [number, number]] = [
  [41.15, -5.8],
  [51.35, 9.7],
];
/**
 * Overlay datasets. Each is fetched only once its overlay is first switched on — all three used
 * to load at startup whatever the settings, 25 MB on every visit with every overlay off by
 * default. All three ship with the app, trimmed to what the map draws:
 * - cities: Natural Earth populated places, 216 KB instead of 19.4 MB (scripts/build-cities.ts);
 * - borders: Natural Earth land boundaries and coastline, within MTG's disk, 1.5 MB (0.6 MB
 *   compressed) instead of 14.6 MB of country polygons from a third-party repository;
 * - departments: IGN ADMIN EXPRESS, 0.5 MB (0.2 MB compressed) instead of 3.4 MB from a repository
 *   without a licence (scripts/build-geo.ts for both).
 */
export const CITIES_DATA_URL = `${import.meta.env.BASE_URL}data/cities.json`;
export const BORDERS_DATA_URL = `${import.meta.env.BASE_URL}data/borders.json`;
export const DEPARTMENTS_DATA_URL = `${import.meta.env.BASE_URL}data/departments.json`;

/**
 * Credits shown in the map's attribution while each overlay is on, and named in the export's
 * watermark when it is drawn. Natural Earth is public domain and asks for no credit, but naming
 * the source costs nothing; the Licence Ouverte asks for the producer and the edition. On the map
 * the IGN credit is kept short, with the dataset in its link: the long form wrapped the credit
 * onto a second line on a phone, under the time dock.
 */
export const NATURAL_EARTH_ATTRIBUTION = '<a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>';
export const IGN_ATTRIBUTION = '<a href="https://geoservices.ign.fr/adminexpress" target="_blank" rel="noopener" title="IGN ADMIN EXPRESS COG CARTO PE, édition 2026">© IGN 2026</a>';

/**
 * The export's watermark, with the sources of the borders, departments and cities it drew after
 * EUMETSAT's: the IGN's licence asks for the credit wherever its data is shown.
 */
export function getWatermarkText(base: string, overlaySources: readonly string[]) {
  const separator = base.lastIndexOf(' | ');
  if (overlaySources.length === 0 || separator === -1) return base;
  const sources = base.slice(0, separator).replace(/^Source:/, 'Sources:');
  return `${[sources, ...overlaySources].join(' · ')}${base.slice(separator)}`;
}

/**
 * `public/data/borders.json` and `departments.json`: each line is `[x0, y0, dx1, dy1, ...]`,
 * integers in units of 1 / `scale` degree, the first point absolute and the next ones as
 * differences from the one before (see scripts/build-geo.ts).
 */
export type LineDataset = { scale: number; lines: number[][] };

/**
 * One feature holding every line, so Leaflet draws the whole layer as a single SVG path instead
 * of thousands of them. Throws on anything that is not a line dataset.
 */
export function decodeLineDataset(data: unknown): GeoJSON.FeatureCollection<GeoJSON.MultiLineString> {
  const { scale, lines } = (data ?? {}) as Partial<LineDataset>;
  if (typeof scale !== 'number' || !(scale > 0) || !Array.isArray(lines)) throw new Error('Not a line dataset');
  const coordinates = lines.map((line) => {
    if (!Array.isArray(line) || line.length < 4 || line.length % 2 !== 0) throw new Error('Not a line dataset');
    const points: GeoJSON.Position[] = [];
    let x = 0;
    let y = 0;
    for (let index = 0; index < line.length; index += 2) {
      x += line[index];
      y += line[index + 1];
      points.push([x / scale, y / scale]);
    }
    return points;
  });
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates } }],
  };
}
export const STORAGE_KEYS = {
  activeLayers: 'mtg_active_layers',
  baseProduct: 'mtg_base_product',
  overlays: 'mtg_overlays',
  overlayOpacity: 'mtg_overlay_opacity',
  overlayBlend: 'mtg_overlay_blend',
  shortcutsEnabled: 'mtg_shortcuts_enabled',
  rainMinimum: 'mtg_rain_minimum',
  autoReduceVisAtNight: 'mtg_auto_reduce_vis_night',
  autoUpdate: 'mtg_auto_update',
  currentTime: 'mtg_current_time',
  fireHotspotEnabled: 'mtg_fire_hotspot_enabled',
  fireHotspotMinBrightness: 'mtg_fire_hotspot_min_brightness',
  fireHotspotMinRedBlueDiff: 'mtg_fire_hotspot_min_red_blue_diff',
  fireHotspotOpacity: 'mtg_fire_hotspot_opacity',
  hdEnhanceEnabled: 'mtg_hd_enhance_enabled',
  hdEnhanceHighlightProtection: 'mtg_hd_enhance_highlight_protection',
  hdEnhanceLocalContrast: 'mtg_hd_enhance_local_contrast',
  hdEnhanceNoiseReduction: 'mtg_hd_enhance_noise_reduction',
  hdEnhancePreset: 'mtg_hd_enhance_preset',
  hdEnhanceRadius: 'mtg_hd_enhance_radius',
  hdEnhanceSaturationAdjust: 'mtg_hd_enhance_saturation_adjust',
  hdEnhanceShadowProtection: 'mtg_hd_enhance_shadow_protection',
  hdEnhanceSharpen: 'mtg_hd_enhance_sharpen',
  hdEnhanceStrength: 'mtg_hd_enhance_strength',
  irStyle: 'mtg_ir_style',
  language: 'mtg_language',
  lastMapView: 'mtg_last_map_view',
  mapOptions: 'mtg_map_options',
  playbackBoomerang: 'mtg_playback_boomerang',
  playbackCustomDate: 'mtg_playback_custom_date',
  playbackCustomEndStep: 'mtg_playback_custom_end_step',
  playbackCustomStartStep: 'mtg_playback_custom_start_step',
  playbackFps: 'mtg_playback_fps',
  playbackQuality: 'mtg_playback_quality',
  playbackPreset: 'mtg_playback_preset',
  rgbHdOpacity: 'mtg_rgb_hd_opacity',
  rgbSaturation: 'mtg_rgb_saturation',
  sandwichOpacity: 'mtg_sandwich_opacity',
  themeMode: 'mtg_theme_mode',
  visBrightness: 'mtg_vis_brightness',
  visContrast: 'mtg_vis_contrast',
} as const;

/** One row of `public/data/cities.json`. */
export type City = {
  lng: number;
  lat: number;
  population: number;
  name: string;
};

export type IrStyle = (typeof IR_STYLES)[number]['id'];
export type HdEnhancementPreset = 'natural' | 'balanced' | 'punchy' | 'analyze' | 'custom';
export type ExportKind = 'vis' | 'rgb' | 'ir' | 'hd' | 'sandwich' | 'hybrid' | 'fog';
export type MapOptions = {
  bordersOpacity: number;
  /** Multiplier on the per-zoom city visibility thresholds in `getVisibleCities`
   * (useDualMapLeaflet.ts): scales the population floor down and the on-screen city cap up as it
   * increases, so 1 keeps the original defaults, <1 shows only the biggest cities, and >1 shows
   * more/smaller ones. */
  cityDensity: number;
  franceDepartmentsOpacity: number;
  showBorders: boolean;
  showCities: boolean;
  showFranceDepartments: boolean;
};

export type ActiveLayers = {
  rgb: boolean;
  vis: boolean;
  ir: boolean;
};

export type MapViewState = {
  lat: number;
  lng: number;
  zoom: number;
};

export const DEFAULT_ACTIVE_LAYERS: ActiveLayers = {
  rgb: true,
  vis: true,
  ir: false,
};

/**
 * What the user picks the map to be built from. `composite` is the RGB/VIS/IR layers and their 7
 * combinations; `fog` is a single image shown on its own, without blending or night fallback.
 * The RGB/VIS/IR selection is kept while fog is shown, but nothing reads it then: renderers get
 * `NO_LAYERS` (see `getRenderedLayers`).
 *
 * GeoColour was a product here too until it duplicated RGB by day; it is now only drawn in place
 * of something else (`DrawnProduct`), and a link or storage entry still naming it means the
 * composite, which shows GeoColour at night anyway.
 */
export type BaseProduct = 'composite' | 'fog';
export const BASE_PRODUCTS: readonly BaseProduct[] = ['composite', 'fog'];
export const DEFAULT_BASE_PRODUCT: BaseProduct = 'composite';

/** What is drawn: the product picked, or GeoColour standing in for fog without an image. */
export type DrawnProduct = BaseProduct | 'geocolour';

/** Solar elevation (degrees, at the map centre) below which the map is treated as night. */
export const NIGHT_ELEVATION = 1.5;

/**
 * The fog / low clouds RGB (Night Microphysics) is made for the night and is not published every
 * day from 10:00 to 13:50 UTC; checked on four dates from June 2025 to March 2026. GeoServer
 * answers a time in that window with an error, or 10:00 with the 09:50 image, and a time before
 * the archive with an error too: none of them is ever asked for.
 */
export const FOG_PRODUCT = {
  archiveStart: '2025-06-06T18:40',
  unpublishedFrom: '10:00',
  unpublishedTo: '13:50',
} as const;

/** Why fog is not drawn at a time: daylight at the map centre, or no image published then. */
export type FogStandInReason = 'day' | 'unpublished';

/** `time` as the app writes it, `YYYY-MM-DDTHH:mm` (a longer ISO string works too). */
export function getFogStandInReason(time: string, solarElevation: number): FogStandInReason | null {
  if (solarElevation >= NIGHT_ELEVATION) return 'day';
  const minute = time.slice(11, 16);
  if (time.slice(0, 16) < FOG_PRODUCT.archiveStart) return 'unpublished';
  if (minute >= FOG_PRODUCT.unpublishedFrom && minute <= FOG_PRODUCT.unpublishedTo) return 'unpublished';
  return null;
}

/**
 * The product actually drawn: fog stays selected while it has no image, and GeoColour shows
 * meanwhile. The map, each export and animation frame, and the freshness probe all read this.
 */
export function getDrawnBaseProduct(product: BaseProduct, time: string, solarElevation: number): DrawnProduct {
  return product === 'fog' && getFogStandInReason(time, solarElevation) !== null ? 'geocolour' : product;
}

/** From a share link or storage: anything unknown falls back to the composite. */
export function sanitizeBaseProduct(input: unknown): BaseProduct {
  return BASE_PRODUCTS.find((product) => product === input) ?? DEFAULT_BASE_PRODUCT;
}

/**
 * Layers drawn over any base, composite or product, in this order, above the fires and below the
 * borders and cities, on the map and in the export alike. One entry per overlay: a new one needs
 * its WMS layer, its first published time and its texts, not a new code path.
 */
export type OverlayId = 'precipitation' | 'lightning';

export type OverlayDefinition = {
  wmsLayer: string;
  /**
   * First time published. The time dimension snaps to the nearest image (`nearestValue="1"`), so
   * a time before this one would silently show this first image: nothing is requested then.
   */
  archiveStart: string;
  /**
   * Layer opacity until the user moves its slider. Below 1 where the layer covers wide areas
   * (rain's lightest class hides the clouds it falls from); 1 for sparse marks.
   */
  defaultOpacity: number;
};

// Key order is drawing order: rain areas first, lightning dots on top of them.
export const OVERLAYS: Record<OverlayId, OverlayDefinition> = {
  precipitation: { wmsLayer: LAYER_PRECIPITATION, archiveStart: '2026-07-23T00:00', defaultOpacity: 0.6 },
  lightning: { wmsLayer: LAYER_LIGHTNING, archiveStart: '2025-05-30T15:00', defaultOpacity: 1 },
};

export const OVERLAY_IDS = Object.keys(OVERLAYS) as OverlayId[];

/** From a share link or storage: unknown ids and repeats are dropped, the order is the drawing order. */
export function sanitizeOverlays(input: unknown): OverlayId[] {
  if (!Array.isArray(input)) return [];
  return OVERLAY_IDS.filter((id) => input.includes(id));
}

export type OverlayOpacity = Record<OverlayId, number>;

/**
 * Each overlay's opacity, from a share link or storage: clamped (rule 5), and the overlay's
 * default where the value is missing or not a number.
 */
export function sanitizeOverlayOpacity(input: unknown): OverlayOpacity {
  const values = (input && typeof input === 'object' ? input : {}) as Partial<Record<OverlayId, unknown>>;
  return Object.fromEntries(OVERLAY_IDS.map((id) => {
    const value = values[id];
    return [id, typeof value === 'number' && Number.isFinite(value)
      ? clampAdjustment('overlayOpacity', value)
      : OVERLAYS[id].defaultOpacity];
  })) as OverlayOpacity;
}

/**
 * How an overlay is laid over the imagery: as published, or multiplied, which keeps the cloud
 * texture visible under the colours. The map sets it as `mix-blend-mode`, the export as
 * `globalCompositeOperation`: both name it the same.
 */
export type OverlayBlend = 'normal' | 'multiply';
export const OVERLAY_BLENDS: readonly OverlayBlend[] = ['normal', 'multiply'];
export type OverlayBlendSettings = Record<OverlayId, OverlayBlend>;

/** From a share link or storage: anything but a known blend is `normal`. */
export function sanitizeOverlayBlend(input: unknown): OverlayBlendSettings {
  const values = (input && typeof input === 'object' ? input : {}) as Partial<Record<OverlayId, unknown>>;
  return Object.fromEntries(OVERLAY_IDS.map((id) => [
    id,
    OVERLAY_BLENDS.find((blend) => blend === values[id]) ?? 'normal',
  ])) as OverlayBlendSettings;
}

/**
 * Rain classes as EUMETSAT's `h40b` style draws them (WMS GetStyles): rates in mm/h from `from`
 * up to `to`, and the colour of each. Below 0.001 nothing is drawn.
 */
export const RAIN_CLASSES: ReadonlyArray<{ from: number; to: number; color: string }> = [
  { from: 0.001, to: 2, color: '#ccffcc' },
  { from: 2, to: 4, color: '#99e699' },
  { from: 4, to: 7, color: '#66cc66' },
  { from: 7, to: 10, color: '#33b333' },
  { from: 10, to: 15, color: '#3399cc' },
  { from: 15, to: 20, color: '#3366ff' },
  { from: 20, to: 25, color: '#0000ff' },
  { from: 25, to: 30, color: '#6600cc' },
  { from: 30, to: 40, color: '#9933cc' },
  { from: 40, to: 50, color: '#cc0099' },
  { from: 50, to: 999999, color: '#800080' },
];
/** The rain rates the threshold can be set to: 0 shows every class, otherwise a class's start. */
export const RAIN_MINIMUM_STEPS: readonly number[] = [0, ...RAIN_CLASSES.slice(1).map((rainClass) => rainClass.from)];
/** Hides the palest class, 0 to 2 mm/h, which covered the clouds over wide areas. */
export const DEFAULT_RAIN_MINIMUM = 2;

/**
 * The rain threshold from a share link or storage: clamped (rule 5), then down to the step at or
 * below it, so it always starts a class. The default where it is missing or not a number.
 */
export function sanitizeRainMinimum(input: unknown): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) return DEFAULT_RAIN_MINIMUM;
  const value = clampAdjustment('rainMinimum', input);
  return [...RAIN_MINIMUM_STEPS].reverse().find((step) => step <= value) ?? 0;
}

/**
 * The style for rain at a threshold: EUMETSAT's own colours, with every class that starts below
 * the threshold transparent. Sent as `SLD_BODY`, so the server draws it and the map and the export
 * get the very same image (rule 1). Checked on the server: the remaining classes come back pixel
 * for pixel as with the default style, at the same speed.
 */
export function buildRainSld(minimum: number): string {
  const entries = RAIN_CLASSES.map((rainClass) => (
    `<ColorMapEntry color="${rainClass.color}" opacity="${rainClass.from < minimum ? 0 : 1}" quantity="${rainClass.to}"/>`
  )).join('');
  return '<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld"><NamedLayer>'
    + `<Name>${LAYER_PRECIPITATION}</Name><UserStyle><FeatureTypeStyle><Rule><RasterSymbolizer>`
    + '<ColorMap type="intervals"><ColorMapEntry color="#000000" opacity="0" quantity="0.001"/>'
    + entries
    + '</ColorMap></RasterSymbolizer></Rule></FeatureTypeStyle></UserStyle></NamedLayer></StyledLayerDescriptor>';
}

/** Extra WMS parameters for an overlay: rain's threshold style, nothing for the others. */
export function getOverlayWmsParams(id: OverlayId, rainMinimum: number): Record<string, string> {
  return id === 'precipitation' ? { sld_body: buildRainSld(rainMinimum) } : {};
}

/** `time` as the app writes it, `YYYY-MM-DDTHH:mm` (a longer ISO string works too). */
export function isOverlayAvailableAt(id: OverlayId, time: string): boolean {
  return time.slice(0, 16) >= OVERLAYS[id].archiveStart;
}

/** The overlays switched on that have an image at `time`: what the map and the export draw. */
export function getDrawnOverlays(overlays: readonly OverlayId[], time: string): OverlayId[] {
  return overlays.filter((id) => isOverlayAvailableAt(id, time));
}

/** No RGB, VIS or IR: what the renderers see while a product other than the composite is shown. */
export const NO_LAYERS: ActiveLayers = { rgb: false, vis: false, ir: false };

/**
 * The layers the renderers draw. Under any product but the composite, none: every rule keyed on
 * a layer (blend, HD enhancement, which controls show) then stands aside by itself.
 */
export function getRenderedLayers(activeLayers: ActiveLayers, baseProduct: DrawnProduct): ActiveLayers {
  return baseProduct === 'composite' ? activeLayers : NO_LAYERS;
}

/** Takes `unknown` because its inputs are: a share link or a storage entry holding `null` used to
 * throw here, on every reload. */
export function sanitizeActiveLayers(input: unknown): ActiveLayers {
  const layers = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof ActiveLayers, unknown>>;
  const result = { rgb: layers.rgb === true, vis: layers.vis === true, ir: layers.ir === true };
  return result.rgb || result.vis || result.ir ? result : { ...DEFAULT_ACTIVE_LAYERS };
}

/** Accepted range of every numeric adjustment, whether it comes from a share link or from storage. */
export const ADJUSTMENT_LIMITS = {
  fireHotspotMinBrightness: [0, 255],
  fireHotspotMinRedBlueDiff: [0, 255],
  fireHotspotOpacity: [0.1, 1],
  overlayOpacity: [0.1, 1],
  rainMinimum: [0, 50],
  hdEnhanceHighlightProtection: [0, 1],
  hdEnhanceLocalContrast: [0, 1],
  hdEnhanceNoiseReduction: [0, 1],
  hdEnhanceRadius: [0.5, 3],
  hdEnhanceSaturationAdjust: [-20, 30],
  hdEnhanceShadowProtection: [0, 1],
  hdEnhanceSharpen: [0, 1],
  hdEnhanceStrength: [0, 1],
  rgbHdOpacity: [0.1, 1],
  rgbSaturation: [0.5, 2],
  sandwichOpacity: [0.1, 1],
  visBrightness: [0.6, 1.8],
  visContrast: [0.6, 2],
} as const satisfies Partial<Record<keyof typeof STORAGE_KEYS, readonly [number, number]>>;
export type AdjustmentName = keyof typeof ADJUSTMENT_LIMITS;

export function clampAdjustment(name: AdjustmentName, value: number): number {
  const [min, max] = ADJUSTMENT_LIMITS[name];
  return Math.max(min, Math.min(max, value));
}

/**
 * Picks between a light- and dark-theme class string. Replaces the
 * `isLight ? 'light classes' : 'dark classes'` ternary repeated throughout the
 * panel components with a single named call.
 */
export function themedClass(isLight: boolean, lightClasses: string, darkClasses: string): string {
  return isLight ? lightClasses : darkClasses;
}

export function getSinglePanelTitle(layers: ActiveLayers, localized: {
  layerPrefix: string;
  none: string;
  rgb: string;
  vis: string;
  ir: string;
}): string {
  const activeLabels: string[] = [];
  if (layers.rgb) activeLabels.push(localized.rgb);
  if (layers.vis) activeLabels.push(localized.vis);
  if (layers.ir) activeLabels.push(localized.ir);
  if (activeLabels.length === 0) return localized.none;
  return `${localized.layerPrefix} ${activeLabels.join(' + ')}`;
}

export function getAvailableExportKindsFromLayers(layers: ActiveLayers, baseProduct: BaseProduct = 'composite'): ExportKind[] {
  if (baseProduct === 'fog') return ['fog'];
  const kinds: ExportKind[] = [];
  if (layers.vis) kinds.push('vis');
  if (layers.rgb) kinds.push('rgb');
  if (layers.ir) kinds.push('ir');
  if (layers.rgb && layers.vis) kinds.push('hd');
  if (layers.vis && layers.ir) kinds.push('sandwich');
  if (layers.rgb && layers.vis && layers.ir) kinds.push('hybrid');
  return kinds;
}

/**
 * The kinds ticked when the export window opens. By day, every kind the layers allow. At night
 * every kind but IR is rendered as its stand-in (GeoColour or raw IR), so a pack of all of them is
 * the same few pictures several times over: tick only the one the map is showing, the composite of
 * the active layers. RGB+IR has no composite kind, and its IR file is the real IR rather than a
 * stand-in.
 */
export function getDefaultExportKinds(
  layers: ActiveLayers,
  isNightFallbackActive: boolean,
  baseProduct: BaseProduct = 'composite',
): ExportKind[] {
  const kinds = getAvailableExportKindsFromLayers(layers, baseProduct);
  if (!isNightFallbackActive || kinds.length <= 1) return kinds;
  const composite = kinds.find((kind) => {
    const kindLayers = getExportKindLayers(kind);
    return kindLayers.rgb === layers.rgb && kindLayers.vis === layers.vis && kindLayers.ir === layers.ir;
  });
  return [composite ?? 'ir'];
}

/** The product an export kind is drawn from: the composite for every kind but a standalone product. */
export function getExportKindProduct(kind: ExportKind): BaseProduct {
  return kind === 'fog' ? 'fog' : 'composite';
}

/** The layer set an export kind is made of — the inverse of `getAvailableExportKindsFromLayers`. */
export function getExportKindLayers(kind: ExportKind): ActiveLayers {
  return {
    rgb: kind === 'rgb' || kind === 'hd' || kind === 'hybrid',
    vis: kind === 'vis' || kind === 'hd' || kind === 'sandwich' || kind === 'hybrid',
    ir: kind === 'ir' || kind === 'sandwich' || kind === 'hybrid',
  };
}

export function getExportLabel(kind: ExportKind, labels: {
  vis: string;
  rgb: string;
  ir: string;
  hd: string;
  hybrid: string;
  sandwich: string;
  fog: string;
}): string {
  if (kind === 'fog') return labels.fog;
  if (kind === 'vis') return labels.vis;
  if (kind === 'rgb') return labels.rgb;
  if (kind === 'ir') return labels.ir;
  if (kind === 'hd') return labels.hd;
  if (kind === 'hybrid') return labels.hybrid;
  return labels.sandwich;
}

/**
 * The on-image badge text and exported filename stem per export kind. Shared between the
 * export renderer (which draws the badge and names the file) and the download modal (which
 * needs to preview that same filename before a single, non-zipped export) so they can't drift
 * apart. The 'hd' kind's naming depends on whether HD enhancement is actually on — it used to
 * always say "HD" even when the enhancement toggle was off, which was misleading.
 */
export function getExportBadge(kind: ExportKind, hdEnhanceEnabled: boolean): string {
  if (kind === 'fog') return 'FOG';
  if (kind === 'vis') return 'VIS';
  if (kind === 'rgb') return 'RGB';
  if (kind === 'ir') return 'IR10.5';
  if (kind === 'hd') return hdEnhanceEnabled ? 'RGB+VIS HD' : 'RGB+VIS';
  if (kind === 'hybrid') return 'VIS+RGB+SANDWICH';
  return 'SANDWICH(IR)';
}

export function getExportFileBaseName(kind: ExportKind, hdEnhanceEnabled: boolean): string {
  if (kind === 'fog') return 'FOG';
  if (kind === 'vis') return 'VIS_0.6';
  if (kind === 'rgb') return 'RGB_TRUE_COLOR';
  if (kind === 'ir') return 'IR10.5';
  if (kind === 'hd') return hdEnhanceEnabled ? 'RGB_VIS_HD' : 'RGB_VIS';
  if (kind === 'hybrid') return 'VIS_RGB_SANDWICH';
  return 'SANDWICH_IR_VIS';
}

export function readStoredNumber(key: string, fallback: number): number {
  try {
    const value = localStorage.getItem(key);
    if (!value) return fallback;

    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    if (value === null) return fallback;
    return value === 'true';
  } catch {
    return fallback;
  }
}

export function readStoredString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

/** A city label's screen box, from its dot at `x`, `y` (pixels at the map's zoom). */
export type LabelBox = { left: number; top: number; right: number; bottom: number };

/**
 * Where a city's dot and name take room, estimated without measuring text: the name runs right of
 * the dot. The font size is the export's, a pixel larger than the map's, and an average glyph is
 * taken as 0.58 em, wide enough for the capitals and hyphens of names like Clermont-Ferrand. The box
 * covers both renderers, the map drawing the name a little under the dot, the export beside it.
 */
export function estimateCityLabelBox(x: number, y: number, name: string, zoom: number): LabelBox {
  const fontPx = zoom >= 8 ? 13 : zoom >= 6 ? 12 : 11;
  return {
    left: x - 3,
    top: y - fontPx * 0.7,
    right: x + 4 + name.length * fontPx * 0.58,
    bottom: y + fontPx * 1.1,
  };
}

/** Whether two label boxes overlap, `gap` pixels of air required between them. */
export function labelBoxesOverlap(a: LabelBox, b: LabelBox, gap = 4): boolean {
  return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
}

export function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function safeSetLocalStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage persistence failures.
  }
}

/**
 * Validators for the two untrusted entry points: the `?view=` share payload and localStorage.
 * Both are deserialised with a bare `as` cast, which is a compile-time assertion and checks
 * nothing at runtime — so whatever a URL or a corrupted storage entry happens to contain arrives
 * in state with its declared type. Numeric snapshot fields were already clamped one by one at the
 * call sites, but the string fields were not, and `currentTime` is consumed structurally
 * (`currentTime.split('T')` in TimeDock). A value of `""`, `12345` or `"2026-08-18 12:00"`
 * therefore threw during render and, with no error boundary, blanked the whole app — permanently
 * so from localStorage, since every reload replayed it and no UI could clear the entry.
 *
 * Both return null rather than a default so callers can distinguish "absent or unusable" from a
 * real restored value — `hadRestoredCurrentTimeRef` depends on exactly that distinction.
 */
const UTC_MINUTE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const UTC_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** First slot every base layer has an image for: `rgb_truecolour` is the last of the three to start
 * (2024-09-23 02:00 in the WMS capabilities). Anything earlier is an empty map. */
export const ARCHIVE_START = '2024-09-23T02:00';
export const ARCHIVE_START_DATE = ARCHIVE_START.slice(0, 10);

export function sanitizeUtcMinuteValue(value: unknown): string | null {
  if (typeof value !== 'string' || !UTC_MINUTE_PATTERN.test(value)) return null;
  const parsed = new Date(`${value}Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  // Round-trip so values the pattern allows but that are not real instants (2026-02-31T25:99,
  // which Date silently rolls over into another day) are rejected rather than quietly shifted.
  return parsed.toISOString().slice(0, 16) === value && value >= ARCHIVE_START ? value : null;
}

export function sanitizeUtcDateValue(value: unknown): string | null {
  if (typeof value !== 'string' || !UTC_DATE_PATTERN.test(value)) return null;
  const parsed = new Date(`${value}T00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10) === value && value >= ARCHIVE_START_DATE ? value : null;
}

export function sanitizeMapOptions(value: unknown, defaults: MapOptions): MapOptions {
  const input = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof MapOptions, unknown>>;
  const num = (raw: unknown, fallback: number, min: number, max: number) => {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
  };
  const bool = (raw: unknown, fallback: boolean) => (typeof raw === 'boolean' ? raw : fallback);

  return {
    bordersOpacity: num(input.bordersOpacity, defaults.bordersOpacity, 0, 1),
    cityDensity: num(input.cityDensity, defaults.cityDensity, 0.2, 3),
    franceDepartmentsOpacity: num(input.franceDepartmentsOpacity, defaults.franceDepartmentsOpacity, 0, 1),
    showBorders: bool(input.showBorders, defaults.showBorders),
    showCities: bool(input.showCities, defaults.showCities),
    showFranceDepartments: bool(input.showFranceDepartments, defaults.showFranceDepartments),
  };
}

export function getLatestAvailableTime(): string {
  const now = new Date();
  now.setMinutes(now.getMinutes() - 20);
  now.setMinutes(Math.floor(now.getMinutes() / 10) * 10);
  now.setSeconds(0);
  now.setMilliseconds(0);
  return now.toISOString().slice(0, 16);
}

/**
 * The WMS layers actually fetched at `currentTime` for a given view — which is NOT the same set as
 * `activeLayers`, and that difference is a real bug source (issue #55). `isNightFallbackActive`
 * puts a stand-in on screen as the base layer at dusk: GeoColour in RGB+VIS mode, raw IR in
 * VIS+IR mode, where neither is what `activeLayers` names; the RGB→IR night transition and the cloud-only-IR composite pull in layers the same way.
 * Any layer rendered but left out of the freshness check gets a timestamp nobody verified it has,
 * and GeoServer answers that with a silently-substituted neighbouring frame rather than an error
 * (see `fetchVerifiedLatestAvailableTime`), which is exactly how two layers end up showing
 * different instants.
 *
 * Deliberately over-inclusive where a layer's use is conditional on a threshold: including a layer
 * that turns out not to be fetched only costs a slightly older synced timestamp, whereas omitting
 * one that is fetched reintroduces the desync this exists to prevent.
 */
export function getRenderedWmsLayers(params: {
  activeLayers: ActiveLayers;
  blendState: Pick<
    LayerBlendState,
    'baseLayer' | 'isVisOverlayEnabled' | 'isIrOverlayEnabled' | 'isCloudOnlyIrMode'
    | 'isRgbBasedCloudOnlyMode' | 'cloudOnlyIrVisMaskWeight'
  >;
  fireHotspotEnabled: boolean;
  /** Drawn overlays only (`getDrawnOverlays`): one without an image at this time is not fetched. */
  overlays?: readonly OverlayId[];
}): string[] {
  const { blendState, fireHotspotEnabled, overlays = [] } = params;
  const layers = new Set<string>();

  if (blendState.baseLayer === 'rgb') layers.add(LAYER_RGB);
  if (blendState.baseLayer === 'vis') layers.add(LAYER_VIS);
  if (blendState.baseLayer === 'ir') layers.add(LAYER_IR);
  if (blendState.baseLayer === 'geocolour') layers.add(LAYER_GEOCOLOUR);
  if (blendState.baseLayer === 'fog') layers.add(LAYER_FOG);

  if (blendState.isVisOverlayEnabled) layers.add(LAYER_VIS);
  if (blendState.isIrOverlayEnabled) layers.add(LAYER_IR);

  // RGB→IR dusk transition: an IR base is faded in underneath the RGB one.
  // Cloud-only-IR composite: always IR, plus whichever layers feed its cloud-detection mask.
  if (blendState.isCloudOnlyIrMode) {
    layers.add(LAYER_IR);
    if (blendState.cloudOnlyIrVisMaskWeight > 0) layers.add(LAYER_VIS);
    if (blendState.isRgbBasedCloudOnlyMode) layers.add(LAYER_RGB);
  }

  if (fireHotspotEnabled) layers.add(LAYER_FIRETEMP);
  overlays.forEach((id) => layers.add(OVERLAYS[id].wmsLayer));

  return [...layers];
}

/**
 * Fetches a single layer's own latest-published time from its scoped WMS capabilities endpoint
 * (`/geoserver/<workspace>/<layer>/ows`, much lighter than the full-workspace GetCapabilities
 * document). Returns null on any network/parse failure so callers can fall back safely.
 */
/** `YYYY-MM-DDTHH:mm` down to the 10-minute step that contains it. */
export function floorToTenMinutes(time: string): string {
  return `${time.slice(0, 15)}0`;
}

async function fetchLayerLatestAvailableTime(layer: string, signal: AbortSignal): Promise<string | null> {
  try {
    const scopedBase = `${WMS_URL_DIRECT.replace(/\/ows$/, '')}/${layer.replace(':', '/')}/ows`;
    const response = await fetch(`${scopedBase}?service=WMS&request=GetCapabilities&version=1.3.0`, { signal });
    if (!response.ok) return null;

    const xmlText = await response.text();
    const dimension = new DOMParser().parseFromString(xmlText, 'text/xml').querySelector('Dimension[name="time"]');
    const defaultTime = dimension?.getAttribute('default');
    if (!defaultTime) return null;

    const parsed = new Date(defaultTime);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 16);
  } catch {
    return null;
  }
}

/**
 * `getLatestAvailableTime()` assumes every layer is published within the same fixed buffer, but
 * EUMETSAT's WMS time dimensions are configured with `nearestValue="1"` (confirmed via each
 * layer's own scoped GetCapabilities) — GeoServer silently snaps an unavailable requested `time`
 * to that *individual* layer's nearest actual acquisition, with no indication in the GetMap
 * response of what time was actually served. When RGB and VIS have a momentary publishing-delay
 * gap that doesn't align (one has already-published data at the naive "latest" timestamp, the
 * other doesn't yet), each layer silently snaps to a different real instant — the two renders
 * then show genuinely different moments even though the app requested the identical `time=`
 * value for both, which is what "VIS and RGB aren't synced" actually is. This probes each
 * currently-active layer's own true latest-published time and returns the earliest of them, so
 * the requested timestamp is guaranteed to genuinely exist for every active layer (sidestepping
 * nearest-value snapping for this specific "jump to latest" action rather than guessing a shared
 * buffer). Falls back to the synchronous heuristic above if any probe fails or times out (4s).
 *
 * The verified probe result is trusted whenever every active layer answered — it is NOT clamped
 * against `fallback`. An earlier version returned `min(earliestAcrossLayers, fallback)`, on the
 * reasoning that the older of the two is the "safer" pick; in practice real per-layer publishing
 * lag is almost always well under `fallback`'s fixed 20-minute buffer, so `earliestAcrossLayers`
 * (verified, guaranteed to exist for every active layer) was almost always *newer* than
 * `fallback` and got silently discarded in favor of the unverified heuristic — reintroducing the
 * exact "assumes a shared fixed buffer" bug this function exists to replace, which is why RGB/VIS
 * could still visibly desync after this fix. The one real failure mode worth guarding against is
 * a capabilities `default` attribute pointing into the future (clock skew, a stale cached
 * response advertising a not-yet-real slot) — that's clamped against actual wall-clock "now"
 * instead, which `fallback`'s 20-minute margin was never a meaningful proxy for.
 *
 * `verified` is the part callers must not ignore (issue #55). This returns a usable timestamp in
 * every case, but only a `verified: true` one is *guaranteed to exist on every rendered layer*; a
 * `verified: false` result is the same unverified heuristic guess the probing exists to replace,
 * handed back because a probe failed, timed out, or answered nonsense. Returning both through one
 * bare string is what let a guess be stored and acted on as if it had been checked — the fixed
 * 20-minute buffer is regularly *shorter* than RGB's real publishing lag (measured at ~28min while
 * VIS sat at ~18min), so the guess lands on a slot RGB does not have, and GeoServer answers it
 * with a neighbouring frame instead of an error. Treat an unverified result as "keep whatever
 * known-good value you already had and retry", never as grounds to move the view forward.
 */
export type LatestAvailableProbe = {
  time: string;
  /** True only when every requested layer answered and the result genuinely exists on all of them. */
  verified: boolean;
};

export async function fetchVerifiedLatestAvailableTime(layers: string[]): Promise<LatestAvailableProbe> {
  const fallback = getLatestAvailableTime();
  if (layers.length === 0) return { time: fallback, verified: false };

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 4000);

  try {
    const results = await Promise.all(layers.map((layer) => fetchLayerLatestAvailableTime(layer, controller.signal)));
    const validTimes = results.filter((value): value is string => value !== null);
    if (validTimes.length !== layers.length) return { time: fallback, verified: false };

    // Floored to the 10-minute grid the slider walks: the lightning layer is published every 5
    // minutes, and on a day it lags the others its latest time can fall between two steps.
    const earliestAcrossLayers = floorToTenMinutes(validTimes.reduce((min, value) => (value < min ? value : min)));
    const nowIso = new Date().toISOString().slice(0, 16);
    if (earliestAcrossLayers > nowIso) return { time: fallback, verified: false };
    return { time: earliestAcrossLayers, verified: true };
  } catch {
    return { time: fallback, verified: false };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * The latest time for a fog view, from the latest time of the other probed layers (GeoColour
 * among them) and fog's own. Fog has no image by day or from 10:00 to 13:50 UTC, and GeoColour
 * shows then: where fog is not drawn at the others' latest time, that time stands. Probing fog
 * alone held "Dernier" on 09:50 until the 14:00 image came out, about 14:30, wherever the map
 * centre was still dark at 09:50, while GeoColour had every slot in between.
 */
export function pickFogLatestTime(othersLatest: string, fogLatest: string, isFogDrawnAt: (time: string) => boolean): string {
  if (!isFogDrawnAt(othersLatest)) return othersLatest;
  return fogLatest < othersLatest ? fogLatest : othersLatest;
}

/** `fetchVerifiedLatestAvailableTime` for a fog view: see `pickFogLatestTime`. */
export async function fetchVerifiedFogLatestAvailableTime(
  otherLayers: string[],
  isFogDrawnAt: (time: string) => boolean,
): Promise<LatestAvailableProbe> {
  const others = otherLayers.filter((layer) => layer !== LAYER_FOG && layer !== LAYER_GEOCOLOUR);
  const [withGeocolour, fog] = await Promise.all([
    fetchVerifiedLatestAvailableTime([...others, LAYER_GEOCOLOUR]),
    fetchVerifiedLatestAvailableTime([LAYER_FOG]),
  ]);
  if (!withGeocolour.verified || !isFogDrawnAt(withGeocolour.time)) return withGeocolour;
  if (!fog.verified) return { time: withGeocolour.time, verified: false };
  return { time: pickFogLatestTime(withGeocolour.time, fog.time, isFogDrawnAt), verified: true };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

export function getSolarElevation(date: Date, latitude: number, longitude: number): number {
  const julianDay = date.getTime() / 86400000 + 2440587.5;
  const daysSinceJ2000 = julianDay - 2451545;

  const meanAnomaly = toRadians((357.5291 + 0.98560028 * daysSinceJ2000) % 360);
  const meanLongitude = (280.46646 + 0.98564736 * daysSinceJ2000) % 360;
  const eclipticLongitude = toRadians(
    (meanLongitude + 1.9148 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly) + 360) % 360,
  );
  const obliquity = toRadians(23.4393 - 0.00000036 * daysSinceJ2000);

  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude), Math.cos(eclipticLongitude));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));

  const gmstHours = (18.697374558 + 24.06570982441908 * daysSinceJ2000) % 24;
  const localSiderealTime = toRadians(((gmstHours * 15 + longitude) % 360 + 360) % 360);

  let hourAngle = localSiderealTime - rightAscension;
  if (hourAngle < -Math.PI) hourAngle += 2 * Math.PI;
  if (hourAngle > Math.PI) hourAngle -= 2 * Math.PI;

  const latitudeRad = toRadians(latitude);
  const elevation = Math.asin(
    Math.sin(latitudeRad) * Math.sin(declination) +
      Math.cos(latitudeRad) * Math.cos(declination) * Math.cos(hourAngle),
  );

  return toDegrees(elevation);
}

export function getDaylightVisFactor(solarElevation: number): number {
  if (solarElevation <= -6) return 0;
  if (solarElevation >= 12) return 1;
  return clamp((solarElevation + 6) / 18, 0, 1);
}

export const HD_ENHANCEMENT_PROFILES: Record<Exclude<HdEnhancementPreset, 'custom'>, {
  sharpen: number;
  contrast: number;
  saturation: number;
}> = {
  natural: { sharpen: 0.8, contrast: 0.85, saturation: 0.8 },
  balanced: { sharpen: 1, contrast: 1, saturation: 1 },
  punchy: { sharpen: 1.2, contrast: 1.25, saturation: 1.15 },
  analyze: { sharpen: 1.35, contrast: 1.35, saturation: 0.9 },
};

export function getHdEnhancementProfile(preset: HdEnhancementPreset): { sharpen: number; contrast: number; saturation: number } {
  return preset === 'custom' ? { sharpen: 1, contrast: 1, saturation: 1 } : HD_ENHANCEMENT_PROFILES[preset];
}

/**
 * The extra boost applied on top of the user's own saturation/brightness/contrast sliders
 * specifically in RGB+VIS-only mode (no IR), where the VIS layer is blended over RGB in
 * `mix-blend-mode: luminosity` to add cloud detail. Shared between the live CSS-filter
 * renderer and the still/GIF export canvas renderer so they can't silently drift apart —
 * they used to each hardcode their own slightly different numbers (e.g. 1.45x/1.30x for
 * the RGB saturation boost), which made exported RGB+VIS images look visibly darker than
 * the live view for the same slider settings.
 */
export const RGB_VIS_FUSION = {
  rgbSaturationBoost: 1.45,
  rgbBrightnessBoost: 1.12,
  visBrightnessBoost: 1.2,
  visContrastBoost: 1.2,
} as const;

/**
 * Whether HD enhancement changes the picture: only in RGB+VIS, the one view where its controls are
 * shown and the only file the export applies it to. The map used to apply it wherever RGB was on,
 * even with the controls hidden, while the export never did.
 */
export function isHdEnhancementActive(activeLayers: ActiveLayers, hdEnhanceEnabled: boolean): boolean {
  return hdEnhanceEnabled && activeLayers.rgb && activeLayers.vis && !activeLayers.ir;
}

/** Multipliers that approximate HD enhancement with CSS filters on the map. */
export type HdPreviewBoost = { saturation: number; brightness: number; visContrast: number };

export const NO_HD_PREVIEW: HdPreviewBoost = { saturation: 1, brightness: 1, visContrast: 1 };

/**
 * The live map cannot run the HD algorithm on its tiles, so it previews it with CSS filters. The
 * export runs the real algorithm on its canvas instead and must not add these on top.
 */
export function computeHdPreviewBoost(settings: {
  strength: number;
  sharpen: number;
  localContrast: number;
  highlightProtection: number;
  shadowProtection: number;
  saturationAdjust: number;
  preset: HdEnhancementPreset;
}): HdPreviewBoost {
  const profile = getHdEnhancementProfile(settings.preset);
  const sharpenWeight = settings.strength * settings.sharpen * profile.sharpen;
  const contrastWeight = settings.strength * settings.localContrast * profile.contrast;
  const highlightCut = settings.highlightProtection * settings.strength * 0.08;
  const shadowLift = settings.shadowProtection * settings.strength * 0.06;
  const saturationFactor = 1 + (settings.saturationAdjust / 100) * settings.strength * profile.saturation;
  return {
    saturation: (1 + sharpenWeight * 0.18) * saturationFactor,
    brightness: Math.max(0.7, 1 + shadowLift - highlightCut + sharpenWeight * 0.04),
    visContrast: 1 + contrastWeight * 0.24,
  };
}

/** Highest RGB saturation either renderer applies. See `computeLayerFilterValues`. */
export const RGB_SATURATION_CEILING = 1.8;

/**
 * The filter values of the RGB layer and of the VIS layer blended over it, for the map and the
 * export alike. They used to be computed on each side, and the export never got the map's ceiling:
 * past about 124 % on the slider, an RGB+VIS export came out far more saturated than the map.
 *
 * The ceiling exists for Safari. Its CSS filters manage `saturate()` against the display's gamut
 * and clip it harder than Chromium: past roughly 1.9 the RGB+VIS view turned a flat yellow-olive
 * with no visible clouds, on real Safari only. The fusion boost (1.45x, always on in RGB+VIS)
 * alone takes the slider's 2.0 there, so every multiplier must stay inside this clamp.
 *
 * `rgbVisFusion` is true for the RGB+VIS view and its file, which boost both layers.
 */
export function computeLayerFilterValues(params: {
  rgbVisFusion: boolean;
  rgbSaturation: number;
  visBrightness: number;
  visContrast: number;
  rgbVisOnlyNightBrightness: number;
  hdPreview?: HdPreviewBoost;
}) {
  const { rgbVisFusion, rgbSaturation, visBrightness, visContrast, rgbVisOnlyNightBrightness } = params;
  const preview = params.hdPreview ?? NO_HD_PREVIEW;
  const saturationBoost = rgbVisFusion ? RGB_VIS_FUSION.rgbSaturationBoost : 1;
  const brightnessBoost = rgbVisFusion ? RGB_VIS_FUSION.rgbBrightnessBoost : 1;
  return {
    rgbSaturation: Math.min(RGB_SATURATION_CEILING, Math.max(0.4, rgbSaturation * saturationBoost * preview.saturation)),
    rgbBrightness: rgbVisOnlyNightBrightness * brightnessBoost * preview.brightness,
    visFusionBrightness: Math.min(2, visBrightness * RGB_VIS_FUSION.visBrightnessBoost * preview.brightness),
    visFusionContrast: Math.min(2.4, visContrast * RGB_VIS_FUSION.visContrastBoost * preview.visContrast),
  };
}

export type LayerBlendState = {
  daylightVisFactor: number;
  visNightFactor: number;
  hybridVisNightFactor: number;
  effectiveSandwichOpacity: number;
  isRgbVisOnlyMode: boolean;
  /** RGB base brightness factor (0.55-1) that dims RGB+VIS-only mode at night; 1 in every other mode. */
  rgbVisOnlyNightBrightness: number;
  hybridVisOpacityCap: number;
  rgbVisOnlyOpacityCap: number;
  /** VIS-on-RGB opacity capped for the RGB+VIS-only blend (no IR involved). */
  effectiveRgbVisOnlyVisOpacity: number;
  /** VIS-on-RGB opacity capped for the RGB+VIS+IR hybrid blend. */
  effectiveHybridOnlyVisOpacity: number;
  /** Whichever of the two above applies to the layers currently active on the map. */
  effectiveHybridVisOpacity: number;
  effectiveHybridIrOpacity: number;
  isHybridMode: boolean;
  isRgbIrMode: boolean;
  isVisIrMode: boolean;
  isNightFallbackActive: boolean;
  /** What stands in for the selected layers once the sun is down, or null when they show as chosen. */
  nightFallbackBase: NightFallbackBase | null;
  baseLayer: 'rgb' | 'ir' | 'vis' | 'geocolour' | 'fog';
  isRgbBasedCloudOnlyMode: boolean;
  isCloudOnlyIrMode: boolean;
  effectiveCloudOnlyIrOpacity: number;
  cloudOnlyIrVisMaskWeight: number;
  /** Floor applied to the cloud-detection alpha in VIS+IR-only mode so IR doesn't vanish at night. */
  cloudOnlyIrNightFloor: number;
  isVisOverlayEnabled: boolean;
  isIrOverlayEnabled: boolean;
  currentVisOverlayOpacity: number;
};

export type NightFallbackBase = 'ir' | 'geocolour';

/**
 * What stands in at night for a layer set that goes dark, or null for one that does not (IR alone,
 * or nothing). A set with IR keeps raw IR: the user asked to see it, and the dusk ramps of #69 are
 * tuned to land on it. A set without IR gets GeoColour, which shows clouds and city lights at night
 * where raw IR would put a layer on screen that nobody chose.
 */
export function getNightFallbackBase(layers: ActiveLayers): NightFallbackBase | null {
  if (!layers.rgb && !layers.vis) return null;
  return layers.ir ? 'ir' : 'geocolour';
}

/**
 * Derives every layer-blending flag/opacity from the active layers and solar elevation.
 * Shared by the live Leaflet renderer and the still/GIF export renderer so the two
 * never drift apart (they previously duplicated this math with a divergent formula).
 */
export function computeLayerBlendState(params: {
  activeLayers: ActiveLayers;
  rgbHdOpacity: number;
  sandwichOpacity: number;
  autoReduceVisAtNight: boolean;
  solarElevation: number;
  /**
   * The product drawn (`getDrawnBaseProduct`), not the one selected: fog by day is GeoColour.
   * A product other than the composite is drawn alone: no overlay, no blend, no night fallback.
   */
  baseProduct?: DrawnProduct;
}): LayerBlendState {
  const { rgbHdOpacity, sandwichOpacity, autoReduceVisAtNight, solarElevation } = params;
  const baseProduct = params.baseProduct ?? 'composite';
  const activeLayers = getRenderedLayers(params.activeLayers, baseProduct);

  const visNightFactor = autoReduceVisAtNight && activeLayers.vis && activeLayers.ir
    ? getDaylightVisFactor(solarElevation)
    : 1;
  const daylightVisFactor = Math.max(0, Math.min(1, getDaylightVisFactor(solarElevation)));
  const hybridVisNightFactor = Math.pow(visNightFactor, 1.6);
  const effectiveSandwichOpacity = sandwichOpacity * visNightFactor;
  const isRgbVisOnlyMode = activeLayers.rgb && activeLayers.vis && !activeLayers.ir;
  const rgbVisNightFade = Math.max(0, Math.min(1, (solarElevation + 2) / 6));
  const rgbVisOnlyNightBrightness = isRgbVisOnlyMode ? 0.55 + rgbVisNightFade * 0.45 : 1;
  // In luminosity blend mode, high VIS opacity can noticeably darken RGB.
  // Keep a conservative dynamic cap to preserve VIS detail without dimming daytime RGB too much.
  const hybridVisOpacityCap = 0.48 + daylightVisFactor * 0.14;
  const rgbVisOnlyOpacityCap = 0.8;
  const rgbVisOnlyNightFactor = Math.max(0.7, visNightFactor);
  const effectiveRgbVisOnlyVisOpacity = Math.min(rgbHdOpacity * rgbVisOnlyNightFactor, rgbVisOnlyOpacityCap);
  const effectiveHybridOnlyVisOpacity = Math.min(rgbHdOpacity * hybridVisNightFactor, hybridVisOpacityCap);
  const effectiveHybridVisOpacity = isRgbVisOnlyMode ? effectiveRgbVisOnlyVisOpacity : effectiveHybridOnlyVisOpacity;
  const effectiveHybridIrOpacity = sandwichOpacity;
  const isHybridMode = activeLayers.rgb && activeLayers.vis && activeLayers.ir;
  const isRgbIrMode = activeLayers.rgb && activeLayers.ir && !activeLayers.vis;
  const isVisIrMode = activeLayers.vis && activeLayers.ir && !activeLayers.rgb;
  // VIS+IR-only mode has no RGB layer to fall back on, but it has the exact same problem as
  // RGB+IR/RGB+VIS+IR at night: its "cloud-only IR" composite (see cloudOnlyIrNightFloor below)
  // uses `mix-blend-mode: color`, which takes its luminosity from the VIS backdrop — once VIS
  // goes dark, that crushes the composite to black no matter how visible the IR overlay itself
  // is. So VIS+IR must switch to the same raw-IR base fallback as the RGB combos once the sun
  // is low, not just the RGB ones.
  // Any mode whose selected layers all go dark at night needs the raw-IR stand-in, which means
  // anything containing RGB or VIS. IR-only is excluded because it is already showing IR.
  //
  // This used to read `(rgb || isVisIrMode) && (vis || ir)`, which effectively required two active
  // layers: RGB+VIS got IR substituted even though IR was not selected, while RGB alone and VIS
  // alone were left showing a black screen all night (issue #71). Substituting is the right call —
  // the "Nuit : affiché en IR 10.5" badge says so plainly — but it has to be applied
  // consistently, and there was no principle under which RGB+VIS qualified and RGB alone did not.
  //
  // What stands in depends on whether IR is selected (see `getNightFallbackBase`): GeoColour where
  // it is not, raw IR where it is. The ramps below are tuned to land on full IR at the switch, and
  // they only run in modes with IR, so GeoColour never meets them.
  const isNightFallbackActive = (activeLayers.rgb || activeLayers.vis) && solarElevation < NIGHT_ELEVATION;
  const nightFallbackBase = isNightFallbackActive ? getNightFallbackBase(activeLayers) : null;
  const baseLayer: LayerBlendState['baseLayer'] = baseProduct !== 'composite'
    ? baseProduct
    : nightFallbackBase
    ? nightFallbackBase
    : activeLayers.rgb
      ? 'rgb'
      : activeLayers.vis
        ? 'vis'
        : 'ir';
  const isRgbBasedCloudOnlyMode = baseLayer === 'rgb' && (isHybridMode || isRgbIrMode);
  // Once baseLayer has switched to raw 'ir' (night fallback above), the base layer already *is*
  // full-opacity IR — the cloud-only-IR composite would just be redundant work on top of it (and,
  // since it's still keyed off isVisIrMode alone, would layer a VIS overlay underneath too).
  const isCloudOnlyIrMode = (isVisIrMode && baseLayer !== 'ir') || isRgbBasedCloudOnlyMode;
  // In VIS+IR-only mode there's no independent RGB signal to fall back on (unlike hybrid
  // mode, whose rgbCloudMask uses a real RGB fetch): the cloud-detection mask is 100% derived
  // from VIS luminosity, which collapses to ~0 at dusk/night regardless of actual cloud cover.
  // Without this floor, `computeCloudOnlyIrRgba`'s alpha follows it to 0 and the whole IR
  // layer fades out in the evening even though the sky is still full of (unlit) clouds.
  // Ramped over [1.5, 12] rather than daylightVisFactor's own [-6, 12] range so it reaches 1
  // (fully opaque) exactly at solarElevation===1.5 — the instant `isNightFallbackActive`
  // hard-switches the base layer to raw, full-opacity IR. Using daylightVisFactor directly left
  // the composite only ~58% opaque right up to that switch, so the swap to the 100%-opaque raw
  // IR base was a visible pop; ramping to 1 by the same threshold makes both sides of the switch
  // land at full opacity, leaving only the (much smaller) blend-mode/filter difference visible.
  //
  // The same collapse happens in the RGB-based cloud-only modes (RGB+IR, RGB+VIS+IR): there the
  // mask leans on `rgbCloudMask`, which needs a luminance above its 120 threshold, and unlit
  // clouds at dusk no longer clear it. Those modes had no floor at all, so their IR contribution
  // faded to roughly half its coverage through twilight and then cut out entirely at the
  // hard switch — measured 54% -> 26% scene coverage between 15° and 2° of solar elevation,
  // while VIS+IR (which had the floor) climbed to 100% over the same range (issue #69).
  //
  // They get a later ramp than VIS+IR on purpose. VIS+IR needs the early [1.5, 12] start because
  // its own VIS backdrop dims from high elevation; the RGB base stays informative much longer, so
  // flooring the whole scene with IR that early would wash out usable daylight imagery. Ramping
  // over [1.5, 6] confines it to civil twilight while still reaching 1 at the switch point.
  const cloudOnlyIrNightFloor = isVisIrMode
    ? Math.max(0, Math.min(1, (12 - solarElevation) / 10.5))
    : isRgbBasedCloudOnlyMode
      ? Math.max(0, Math.min(1, (6 - solarElevation) / 4.5))
      : 0;
  // sandwichOpacity is the user's daytime "how strong should the IR tint be" slider (defaults to
  // a subtle 0.4) — left alone in full daylight, but that same 40% layer opacity made the whole
  // composite nearly invisible once the backdrop started dimming toward dusk (a faint tint over
  // an already-dim backdrop reads as "gone", not "subtle"). Ramping the layer's own opacity up in
  // step with cloudOnlyIrNightFloor is what gets it to full strength by the time baseLayer
  // hard-switches to raw IR, instead of staying capped at the user's daytime preference all the
  // way through dusk. One expression for every cloud-only mode: this used to apply only to
  // VIS+IR, while the RGB-based branch multiplied by `(1 - rgbToIrTransition)` — a factor that
  // was provably always 1, since it needed `baseLayer === 'rgb'` and a solar elevation below the
  // threshold that forces `baseLayer` to 'ir' (issue #69).
  const effectiveCloudOnlyIrOpacity = isCloudOnlyIrMode
    ? Math.max(effectiveHybridIrOpacity, cloudOnlyIrNightFloor)
    : 0;
  const hybridVisMaskWeight = Math.min(0.35, Math.max(0, (daylightVisFactor - 0.35) / 0.65));
  const cloudOnlyIrVisMaskWeight = isHybridMode ? hybridVisMaskWeight : isVisIrMode ? 1 : 0;
  // GeoColour at night is a finished picture: VIS, not yet black at the switch, would only brighten it.
  const isVisOverlayEnabled = activeLayers.vis && baseLayer !== 'vis' && nightFallbackBase !== 'geocolour';
  const isIrOverlayEnabled = activeLayers.ir && baseLayer !== 'ir';
  const currentVisOverlayOpacity = activeLayers.rgb ? effectiveHybridVisOpacity : effectiveSandwichOpacity;

  return {
    daylightVisFactor,
    visNightFactor,
    hybridVisNightFactor,
    effectiveSandwichOpacity,
    isRgbVisOnlyMode,
    rgbVisOnlyNightBrightness,
    hybridVisOpacityCap,
    rgbVisOnlyOpacityCap,
    effectiveRgbVisOnlyVisOpacity,
    effectiveHybridOnlyVisOpacity,
    effectiveHybridVisOpacity,
    effectiveHybridIrOpacity,
    isHybridMode,
    isRgbIrMode,
    isVisIrMode,
    isNightFallbackActive,
    nightFallbackBase,
    baseLayer,
    isRgbBasedCloudOnlyMode,
    isCloudOnlyIrMode,
    effectiveCloudOnlyIrOpacity,
    cloudOnlyIrVisMaskWeight,
    cloudOnlyIrNightFloor,
    isVisOverlayEnabled,
    isIrOverlayEnabled,
    currentVisOverlayOpacity,
  };
}

export type FireHotspotThresholds = {
  /** Minimum (red - blue) channel gap, 0-255. Fire Temperature RGB renders land/sea in blue-ish
   * tones and fires in red/orange/yellow, so this is the primary discriminator. */
  minRedBlueDiff: number;
  /** Minimum brightness (max of R/G/B), 0-255. Filters out dim reddish noise (e.g. sun glint,
   * bare soil at low sun angle) that passes the red/blue gap but isn't an actual hotspot. */
  minBrightness: number;
};

export const DEFAULT_FIRE_HOTSPOT_THRESHOLDS: FireHotspotThresholds = {
  minRedBlueDiff: 60,
  minBrightness: 140,
};

/**
 * Isolates fire hotspot pixels out of a Fire Temperature RGB tile. That WMS layer has no alpha
 * transparency of its own (it's a full-disk composite, not sparse markers on a transparent
 * background) and renders land/sea/cloud in blue-ish tones with fires in red-orange-to-white —
 * but daytime bare soil/desert/coastline can also read as mildly red, so a fixed threshold would
 * false-positive. The thresholds are therefore exposed as live-adjustable sliders
 * (`FireHotspotThresholds`) rather than baked-in constants. Shared by the live per-tile renderer
 * (useDualMapLeaflet) and the still/GIF export renderer (dualMapExport) for the same reason as
 * `computeCloudOnlyIrRgba` below.
 */
export function computeFireHotspotRgba(
  fireData: Uint8ClampedArray,
  thresholds: FireHotspotThresholds,
  alphaMultiplier = 1,
): Uint8ClampedArray {
  const { minRedBlueDiff, minBrightness } = thresholds;
  const out = new Uint8ClampedArray(fireData.length);

  for (let i = 0; i < out.length; i += 4) {
    const r = fireData[i];
    const g = fireData[i + 1];
    const b = fireData[i + 2];
    const brightness = Math.max(r, g, b);
    const redBlueDiff = r - b;

    if (redBlueDiff < minRedBlueDiff || brightness < minBrightness) {
      out[i + 3] = 0;
      continue;
    }

    const intensity = Math.max(0.55, Math.min(1, (redBlueDiff - minRedBlueDiff) / 120));
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = Math.round(255 * intensity * alphaMultiplier);
  }

  return out;
}

export type CloudOnlyIrRenderOptions = {
  visMaskWeight: number;
  alphaMultiplier?: number;
  /** Minimum cloud-detection alpha (0-1), used to keep IR visible in VIS+IR-only mode at night. */
  nightFloor?: number;
};

/**
 * Blends VIS/RGB cloud-detection masks with the IR band into a cloud-only RGBA buffer.
 * Shared by the live per-tile renderer (useDualMapLeaflet) and the still/GIF export
 * renderer (dualMapExport) so the two cloud-detection algorithms never drift apart.
 */
export function computeCloudOnlyIrRgba(
  visData: Uint8ClampedArray | null,
  rgbData: Uint8ClampedArray | null,
  irData: Uint8ClampedArray,
  options: CloudOnlyIrRenderOptions,
): Uint8ClampedArray {
  const { visMaskWeight, alphaMultiplier = 1, nightFloor = 0 } = options;
  const normalizedVisWeight = Math.max(0, Math.min(1, visMaskWeight));
  const normalizedNightFloor = Math.max(0, Math.min(1, nightFloor));
  const visThresholdBase = 90;
  const visThresholdSpan = 100;
  const rgbThresholdBase = 120;
  const rgbThresholdSpan = 90;
  const satBoost = 1.2;

  const out = new Uint8ClampedArray(irData.length);

  for (let i = 0; i < out.length; i += 4) {
    const visLum = visData ? (visData[i] + visData[i + 1] + visData[i + 2]) / 3 : 0;
    const rgbLum = rgbData ? (rgbData[i] + rgbData[i + 1] + rgbData[i + 2]) / 3 : visLum;

    const rgbCloudMask = Math.min(1, Math.max(0, (rgbLum - rgbThresholdBase) / rgbThresholdSpan));
    const visCloudMask = Math.min(1, Math.max(0, (visLum - visThresholdBase) / visThresholdSpan));
    const refinedCloudMask = rgbCloudMask * (1 - normalizedVisWeight) + visCloudMask * normalizedVisWeight;
    // RGB floor increases only when VIS becomes unreliable (dusk/night).
    const rgbFloorFactor = (1 - normalizedVisWeight) * 0.85;
    const cloudMask = Math.max(rgbCloudMask * rgbFloorFactor, refinedCloudMask, normalizedNightFloor);

    if (cloudMask < 0.02) {
      out[i + 3] = 0;
      continue;
    }

    const irR = irData[i];
    const irG = irData[i + 1];
    const irB = irData[i + 2];
    const mean = (irR + irG + irB) / 3;

    out[i] = Math.max(0, Math.min(255, mean + (irR - mean) * satBoost));
    out[i + 1] = Math.max(0, Math.min(255, mean + (irG - mean) * satBoost));
    out[i + 2] = Math.max(0, Math.min(255, mean + (irB - mean) * satBoost));
    out[i + 3] = Math.round(255 * cloudMask * alphaMultiplier);
  }

  return out;
}

export function clampMapView(input: MapViewState | null | undefined): MapViewState | null {
  if (!input) return null;
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  const zoom = Number(input.zoom);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(zoom)) return null;
  return {
    lat: Math.max(-85, Math.min(85, lat)),
    lng: Math.max(-180, Math.min(180, lng)),
    zoom: Math.max(3, Math.min(11, Math.round(zoom))),
  };
}

export function getAnimationExportKind(layers: ActiveLayers, baseProduct: BaseProduct): ExportKind {
  if (baseProduct === 'fog') return 'fog';
  if (layers.rgb && layers.vis && layers.ir) return 'hybrid';
  if (layers.rgb && layers.vis) return 'hd';
  if (layers.vis && layers.ir) return 'sandwich';
  if (layers.rgb) return 'rgb';
  if (layers.vis) return 'vis';
  return 'ir';
}
