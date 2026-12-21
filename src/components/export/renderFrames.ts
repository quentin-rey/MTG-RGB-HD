import L from 'leaflet';

import { drawFiltered } from '../canvasFilter';
import {
  computeCloudOnlyIrRgba,
  computeFireHotspotRgba,
  computeLayerBlendState,
  computeLayerFilterValues,
  getExportBadge,
  getExportKindLayers,
  getDrawnOverlays,
  getExportKindProduct,
  getExportFileBaseName,
  getSolarElevation,
  isHdEnhancementActive,
  LAYER_FIRETEMP,
  LAYER_GEOCOLOUR,
  LAYER_FOG,
  getDrawnBaseProduct,
  getFogStandInReason,
  LAYER_IR,
  LAYER_RGB,
  LAYER_VIS,
  type ActiveLayers,
  type City,
  type ExportKind,
  type HdEnhancementPreset,
  type IrStyle,
  type LayerBlendState,
  type MapOptions,
  OVERLAYS,
  type OverlayId,
  type OverlayOpacity,
  type OverlayBlendSettings,
  DEFAULT_RAIN_MINIMUM,
  getOverlayWmsParams,
} from '../dualMapViewerShared';
import { RENDER_CANCELLED, WMS_TIME_UNAVAILABLE } from '../exportErrors';
import type { Language } from '../i18n';
import { buildWmsUrl, COMPACT_SOURCE_FORMAT, LOSSLESS_SOURCE_FORMAT } from '../wmsUrl';

import { LABEL_FONT_STACK, type StandInBadge, applyTopInfoBadges, applyWatermark, getExportOverlayLocale } from './exportOverlay';
import { applyHdEnhancement } from './hdEnhancement';
import { loadImage } from './wmsImage';

export type StillImageFormat = 'png' | 'jpeg';

export type DownloadSatellitePackOptions = {
  requestedKinds: ExportKind[];
  map: L.Map;
  mapContainer: HTMLDivElement;
  currentTime: string;
  activeLayers: ActiveLayers;
  /** Overlays switched on. Each frame draws those with an image at its own time. */
  overlays?: readonly OverlayId[];
  /** Each overlay's opacity, the value the map shows it with (rule 1). Missing: its default. */
  overlayOpacity?: Partial<OverlayOpacity>;
  /** How each overlay is laid over the imagery, as on the map (rule 1). Missing: as published. */
  overlayBlend?: Partial<OverlayBlendSettings>;
  /** Rain classes starting below this rate are not drawn, as on the map. Missing: the default. */
  rainMinimum?: number;
  fireHotspotEnabled: boolean;
  fireHotspotMinBrightness: number;
  fireHotspotMinRedBlueDiff: number;
  fireHotspotOpacity: number;
  irStyle: IrStyle;
  visBrightness: number;
  visContrast: number;
  hdEnhanceEnabled: boolean;
  hdEnhanceHighlightProtection: number;
  hdEnhanceLocalContrast: number;
  hdEnhanceNoiseReduction: number;
  hdEnhancePreset: HdEnhancementPreset;
  hdEnhanceRadius: number;
  hdEnhanceSaturationAdjust: number;
  hdEnhanceShadowProtection: number;
  hdEnhanceSharpen: number;
  hdEnhanceStrength: number;
  rgbSaturation: number;
  rgbHdOpacity: number;
  sandwichOpacity: number;
  autoReduceVisAtNight: boolean;
  mapOptions: MapOptions;
  language: Language;
  /** Overlay data, pending until its first download ends; null while the overlay was never enabled. */
  bordersData: Promise<GeoJSON.GeoJsonObject | null> | null;
  departmentsData: Promise<GeoJSON.GeoJsonObject | null> | null;
  cityLoadPromise: Promise<void> | null;
  getVisibleCities: (bounds: L.LatLngBounds, zoom: number) => City[];
  maxDimension?: number;
  imageFormat?: StillImageFormat;
  onProgress?: (progress: number) => void;
};

/**
 * Everything an export draws from, whatever it exports. All of it required: the options above
 * have defaults for the script, but the app must pass what its map shows (rule 1).
 */
export type ExportSource = Required<
  Omit<DownloadSatellitePackOptions, 'requestedKinds' | 'currentTime' | 'maxDimension' | 'imageFormat' | 'onProgress'>
>;

/** The part of it that is settings: the rest is the live map and its data. */
export type RenderSettings = Omit<
  ExportSource,
  'map' | 'mapContainer' | 'bordersData' | 'departmentsData' | 'cityLoadPromise' | 'getVisibleCities'
>;

type RenderSatelliteFramesOptions = Omit<DownloadSatellitePackOptions, 'currentTime'> & {
  currentTime: string;
  maxDimension?: number;
  /**
   * Fetch RGB and VIS as `image/vnd.jpeg-png`: JPEG where the image is opaque, PNG where it has
   * transparency (the edge of the disc). An RGB tile measured 137 KB in PNG and 13 KB this way.
   * For the animation and the previews only (OPT-01 in the audit): the still export keeps PNG,
   * so "PNG (sans perte)" stays lossless. IR and fires stay PNG everywhere.
   */
  compactSources?: boolean;
};

async function renderSatelliteFrames(options: RenderSatelliteFramesOptions): Promise<{
  width: number;
  height: number;
  files: Array<{
    descriptor: {
      kind: ExportKind;
      badge: string;
      fileBaseName: string;
      sourceCanvas: HTMLCanvasElement;
      isNightFallback: boolean;
    };
    blob: Blob;
  }>;
}> {
  const {
    requestedKinds,
    map,
    mapContainer,
    currentTime,
    activeLayers,
    overlays = [],
    overlayOpacity = {},
    overlayBlend = {},
    rainMinimum = DEFAULT_RAIN_MINIMUM,
    fireHotspotEnabled,
    fireHotspotMinBrightness,
    fireHotspotMinRedBlueDiff,
    fireHotspotOpacity,
    irStyle,
    visBrightness,
    visContrast,
    hdEnhanceEnabled,
    hdEnhanceHighlightProtection,
    hdEnhanceLocalContrast,
    hdEnhanceNoiseReduction,
    hdEnhancePreset,
    hdEnhanceRadius,
    hdEnhanceSaturationAdjust,
    hdEnhanceShadowProtection,
    hdEnhanceSharpen,
    hdEnhanceStrength,
    rgbSaturation,
    rgbHdOpacity,
    sandwichOpacity,
    autoReduceVisAtNight,
    mapOptions,
    language,
    bordersData,
    departmentsData,
    cityLoadPromise,
    getVisibleCities,
    imageFormat = 'png',
    onProgress,
    compactSources = false,
  } = options;

  if (requestedKinds.length === 0) return { width: 0, height: 0, files: [] };
  const colourSourceFormat = compactSources ? COMPACT_SOURCE_FORMAT : LOSSLESS_SOURCE_FORMAT;

  // Computed fresh from this call's own `currentTime` (rather than passed in once by the
  // caller) so animation exports get each frame's own correct day/night state — this function
  // is called once per frame (see renderAnimationFrameBlobs), and reusing a single solar
  // elevation captured from whatever time the live view happened to show when the export was
  // triggered meant every frame in the animation inherited that one moment's day/night verdict.
  // A GIF spanning both daytime and post-dusk hours would render either all-composite or
  // all-raw-IR throughout, depending on what time it was on screen when you clicked export.
  const mapCenter = map.getCenter();
  const exportSolarElevation = getSolarElevation(new Date(currentTime + 'Z'), mapCenter.lat, mapCenter.lng);
  const exportBounds = map.getBounds();
  const ne = L.CRS.EPSG3857.project(exportBounds.getNorthEast());
  const sw = L.CRS.EPSG3857.project(exportBounds.getSouthWest());
  const bbox = `${sw.x},${sw.y},${ne.x},${ne.y}`;
  const rect = mapContainer.getBoundingClientRect();
  const rawWidth = Math.max(64, Math.round(rect.width));
  const rawHeight = Math.max(64, Math.round(rect.height));
  const maxDimension = Math.max(64, Math.min(options.maxDimension ?? 4096, 4096));
  // Always scale to hit maxDimension on the longer side — both up and down. WMS renders the
  // requested pixel size server-side (it's not a browser canvas upscale), so this is a real
  // resolution change, not just cosmetic. A `Math.min(1, ...)` here (i.e. only ever downscaling
  // from the on-screen map container's current CSS size) meant every resolution option above the
  // container's own size behaved identically, since the container is rarely wider than ~1920px —
  // picking 2560 or 4096 silently produced the same image as 1920.
  const scale = maxDimension / Math.max(rawWidth, rawHeight);
  const width = Math.max(64, Math.round(rawWidth * scale));
  const height = Math.max(64, Math.round(rawHeight * scale));
  // Badge/watermark/city-label text is drawn at fixed pixel sizes designed for the on-screen
  // container size (rawWidth/rawHeight) — without scaling those sizes up for higher export
  // resolutions, they'd shrink to an unreadable fraction of a 4096px-wide image. Never scale
  // below 1x (that would make text bigger than the source design at low resolutions).
  const overlayScale = Math.max(1, scale);
  const isoTime = new Date(currentTime + 'Z').toISOString();
  const { effectiveHybridOnlyVisOpacity: exportHybridVisOpacity } = computeLayerBlendState({
    activeLayers,
    rgbHdOpacity,
    sandwichOpacity,
    autoReduceVisAtNight,
    solarElevation: exportSolarElevation,
  });
  const exportUtcLabel = `${currentTime.replace('T', ' ')} UTC`;
  const exportOverlayLocale = getExportOverlayLocale(language);
  const selectedKinds = new Set(requestedKinds);

  /*
   * Each kind is rendered the way the live map renders its own layer set, including at night. The
   * live view swaps the base for a stand-in once the sun is down (`isNightFallbackActive`): raw IR,
   * with VIS only `screen`-blended over it, or GeoColour alone where IR is not selected; issue #71 made that identical across every mode. This renderer was
   * left behind, so the same 22:00 scene came out at 26/255 mean luminance in RGB+VIS, 7 in RGB
   * alone and 125 in VIS+IR, against 94 on the map for all of them — and since the in-app animation
   * plays these frames, it went dark the moment it crossed dusk.
   *
   * Deciding per kind rather than from `activeLayers` matters for a pack: with all three layers on,
   * the plain 'ir' kind is still IR by day and night, while every kind involving RGB or VIS switches.
   */
  const kindBlendByKind = new Map<ExportKind, LayerBlendState>();
  const kindBlendFor = (kind: ExportKind): LayerBlendState => {
    let blend = kindBlendByKind.get(kind);
    if (!blend) {
      blend = computeLayerBlendState({
        activeLayers: getExportKindLayers(kind),
        rgbHdOpacity,
        sandwichOpacity,
        autoReduceVisAtNight,
        solarElevation: exportSolarElevation,
        // Fog without an image at this frame's time is drawn as GeoColour, as on the map.
        baseProduct: getDrawnBaseProduct(getExportKindProduct(kind), currentTime, exportSolarElevation),
      });
      kindBlendByKind.set(kind, blend);
    }
    return blend;
  };
  const nightFallbackFor = (kind: ExportKind) => kindBlendFor(kind).nightFallbackBase;
  const isNightFallbackKind = (kind: ExportKind) => nightFallbackFor(kind) !== null;
  // The same rule as the map: HD enhancement exists in RGB+VIS only. With all three layers on, the
  // RGB+VIS file of a pack used to get it although the map showed none.
  const isHdActive = isHdEnhancementActive(activeLayers, hdEnhanceEnabled);
  const plainFilters = computeLayerFilterValues({
    rgbVisFusion: false,
    rgbSaturation,
    visBrightness,
    visContrast,
    rgbVisOnlyNightBrightness: 1,
  });
  const dayKinds = new Set(requestedKinds.filter((kind) => !isNightFallbackKind(kind)));
  const hasIrNightFallbackKind = requestedKinds.some((kind) => nightFallbackFor(kind) === 'ir');

  // The IR night fallback needs IR for every kind it covers, and VIS only where the live view would
  // still lay it over the IR base. The GeoColour one needs GeoColour alone.
  const needsVis = dayKinds.has('vis') || dayKinds.has('hd') || dayKinds.has('sandwich') || dayKinds.has('hybrid')
    || requestedKinds.some((kind) => isNightFallbackKind(kind) && kindBlendFor(kind).isVisOverlayEnabled);
  const needsRgb = dayKinds.has('rgb') || dayKinds.has('hd') || dayKinds.has('hybrid');
  const needsIr = selectedKinds.has('ir')
    || dayKinds.has('sandwich')
    || dayKinds.has('hybrid')
    || hasIrNightFallbackKind;

  // A standalone product is drawn as published, like its tiles on the map, and so is GeoColour
  // standing in at night or for fog.
  const needsGeocolour = requestedKinds.some((kind) => kindBlendFor(kind).baseLayer === 'geocolour');
  const needsFog = requestedKinds.some((kind) => kindBlendFor(kind).baseLayer === 'fog');
  const fogStandInReason = getFogStandInReason(currentTime, exportSolarElevation);

  // Overlays stay lossless and transparent whatever the source format: a compact JPEG of a layer
  // that is empty almost everywhere would cover the whole picture.
  // An overlay that fails to load costs the overlay, not the picture: in an animation, the frame
  // stays, without it.
  const wantedOverlays = getDrawnOverlays(overlays, currentTime);

  const [imgVis, imgRgb, imgIr, imgFiretemp, imgGeocolour, imgFog, overlayImages] = await Promise.all([
    needsVis ? loadImage(buildWmsUrl(LAYER_VIS, '', bbox, width, height, isoTime, colourSourceFormat)) : Promise.resolve(undefined),
    needsRgb ? loadImage(buildWmsUrl(LAYER_RGB, '', bbox, width, height, isoTime, colourSourceFormat)) : Promise.resolve(undefined),
    needsIr ? loadImage(buildWmsUrl(LAYER_IR, irStyle, bbox, width, height, isoTime)) : Promise.resolve(undefined),
    fireHotspotEnabled ? loadImage(buildWmsUrl(LAYER_FIRETEMP, '', bbox, width, height, isoTime)) : Promise.resolve(undefined),
    needsGeocolour ? loadImage(buildWmsUrl(LAYER_GEOCOLOUR, '', bbox, width, height, isoTime, colourSourceFormat)) : Promise.resolve(undefined),
    needsFog ? loadImage(buildWmsUrl(LAYER_FOG, '', bbox, width, height, isoTime, colourSourceFormat)) : Promise.resolve(undefined),
    Promise.all(wantedOverlays.map((id) => (
      loadImage(buildWmsUrl(
        OVERLAYS[id].wmsLayer, '', bbox, width, height, isoTime, LOSSLESS_SOURCE_FORMAT, getOverlayWmsParams(id, rainMinimum),
      )).catch(() => null)
    ))),
  ]);
  const drawnOverlays = wantedOverlays.filter((_id, index) => overlayImages[index] !== null);
  onProgress?.(25);

  const visTempCanvas = document.createElement('canvas');
  visTempCanvas.width = width;
  visTempCanvas.height = height;
  const visTempCtx = visTempCanvas.getContext('2d')!;
  if (imgVis) {
    drawFiltered(visTempCtx, imgVis, `brightness(${visBrightness}) contrast(${visContrast})`);
  }

  const visRawCanvas = document.createElement('canvas');
  visRawCanvas.width = width;
  visRawCanvas.height = height;
  const visRawCtx = visRawCanvas.getContext('2d')!;
  if (imgVis) {
    visRawCtx.drawImage(imgVis, 0, 0);
  }

  const rgbTempCanvas = document.createElement('canvas');
  rgbTempCanvas.width = width;
  rgbTempCanvas.height = height;
  const rgbTempCtx = rgbTempCanvas.getContext('2d')!;
  if (imgRgb) {
    drawFiltered(rgbTempCtx, imgRgb, `saturate(${Math.round(plainFilters.rgbSaturation * 100)}%)`);
  }

  const rgbRawCanvas = document.createElement('canvas');
  rgbRawCanvas.width = width;
  rgbRawCanvas.height = height;
  const rgbRawCtx = rgbRawCanvas.getContext('2d')!;
  if (imgRgb) {
    rgbRawCtx.drawImage(imgRgb, 0, 0);
  }

  const irTempCanvas = document.createElement('canvas');
  irTempCanvas.width = width;
  irTempCanvas.height = height;
  const irTempCtx = irTempCanvas.getContext('2d')!;
  if (imgIr) {
    irTempCtx.drawImage(imgIr, 0, 0);
  }

  const composeVisOverlayCanvas = (
    baseCanvas: HTMLCanvasElement,
    overlayOpacity: number,
    blendMode: GlobalCompositeOperation,
  ) => {
    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = width;
    outputCanvas.height = height;
    const outputCtx = outputCanvas.getContext('2d')!;

    outputCtx.drawImage(baseCanvas, 0, 0);
    outputCtx.globalCompositeOperation = blendMode;
    outputCtx.globalAlpha = overlayOpacity;
    outputCtx.drawImage(visTempCanvas, 0, 0);
    outputCtx.globalCompositeOperation = 'source-over';
    outputCtx.globalAlpha = 1;

    return outputCanvas;
  };

  const createCloudOnlyIrCanvas = (
    visMaskData: Uint8ClampedArray,
    rgbMaskData: Uint8ClampedArray | null,
    irData: Uint8ClampedArray,
    visMaskWeight: number,
    overlayOpacity: number,
    nightFloor = 0,
  ) => {
    const cloudOnlyIrCanvas = document.createElement('canvas');
    cloudOnlyIrCanvas.width = width;
    cloudOnlyIrCanvas.height = height;
    const cloudOnlyIrCtx = cloudOnlyIrCanvas.getContext('2d')!;
    const cloudOnlyIrImage = cloudOnlyIrCtx.createImageData(width, height);
    cloudOnlyIrImage.data.set(
      computeCloudOnlyIrRgba(visMaskData, rgbMaskData, irData, { visMaskWeight, alphaMultiplier: overlayOpacity, nightFloor }),
    );

    cloudOnlyIrCtx.putImageData(cloudOnlyIrImage, 0, 0);
    return cloudOnlyIrCanvas;
  };

  const shouldExportHd = dayKinds.has('hd') && activeLayers.rgb && activeLayers.vis;
  const shouldExportSandwich = dayKinds.has('sandwich') && activeLayers.ir && activeLayers.vis;
  const shouldExportHybrid = dayKinds.has('hybrid') && activeLayers.rgb && activeLayers.vis && activeLayers.ir;
  // The 'hd' (RGB+VIS) export below starts from the *raw* RGB: it applies the RGB_VIS_FUSION boost
  // itself, matching the live view's single-pass filter. Reusing rgbTempCanvas/visTempCanvas
  // (already filtered once for the plain 'rgb'/'vis' exports) would filter twice, squaring the
  // saturation/contrast boost and making the export visibly darker/harsher than the live view for
  // the same slider settings — this was a real bug.
  const visRawData = imgVis ? visRawCtx.getImageData(0, 0, width, height).data : null;
  const rgbRawData = imgRgb ? rgbRawCtx.getImageData(0, 0, width, height).data : null;
  const irRawData = imgIr ? irTempCtx.getImageData(0, 0, width, height).data : null;

  const rgbHdCanvas = shouldExportHd ? (() => {
    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = width;
    outputCanvas.height = height;
    const outputCtx = outputCanvas.getContext('2d')!;
    // This kind's own blend, not the active layers': in an RGB+VIS+IR pack this file must still dim
    // and keep its VIS opacity at dusk the way the RGB+VIS view does.
    const { rgbVisOnlyNightBrightness, effectiveRgbVisOnlyVisOpacity } = kindBlendFor('hd');
    const fusion = computeLayerFilterValues({
      rgbVisFusion: true,
      rgbSaturation,
      visBrightness,
      visContrast,
      rgbVisOnlyNightBrightness,
    });

    drawFiltered(
      outputCtx,
      rgbRawCanvas,
      `saturate(${Math.round(fusion.rgbSaturation * 100)}%) brightness(${Math.round(fusion.rgbBrightness * 100)}%)`,
    );
    if (imgVis) {
      outputCtx.globalCompositeOperation = 'luminosity';
      outputCtx.globalAlpha = effectiveRgbVisOnlyVisOpacity;
      drawFiltered(
        outputCtx,
        visRawCanvas,
        `brightness(${fusion.visFusionBrightness}) contrast(${fusion.visFusionContrast})`,
      );
      outputCtx.globalCompositeOperation = 'source-over';
      outputCtx.globalAlpha = 1;
    }

    return isHdActive
      ? applyHdEnhancement(outputCanvas, {
        strength: hdEnhanceStrength,
        sharpen: hdEnhanceSharpen,
        radius: hdEnhanceRadius,
        localContrast: hdEnhanceLocalContrast,
        highlightProtection: hdEnhanceHighlightProtection,
        saturationAdjust: hdEnhanceSaturationAdjust,
        noiseReduction: hdEnhanceNoiseReduction,
        shadowProtection: hdEnhanceShadowProtection,
        preset: hdEnhancePreset,
      })
      : outputCanvas;
  })() : null;
  const sandwichCanvas = shouldExportSandwich && visRawData && irRawData ? (() => {
    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = width;
    outputCanvas.height = height;
    const outputCtx = outputCanvas.getContext('2d')!;
    // This kind's own blend, not the active layers': with RGB+VIS+IR on, the pack's VIS+IR file
    // must still ramp like VIS+IR does on the map, which starts earlier than the RGB-based modes.
    const { cloudOnlyIrNightFloor, effectiveCloudOnlyIrOpacity } = kindBlendFor('sandwich');

    // Daytime only: at night this kind goes through `buildNightFallbackCanvas` like every other.
    outputCtx.drawImage(visTempCanvas, 0, 0);
    // The live view's dusk underlay (`.ir-fallback-base-layer-tiles`): grayscale IR faded in under
    // the composite so its `color` blend has a backdrop to take luminosity from as VIS dims.
    if (cloudOnlyIrNightFloor > 0.01) {
      outputCtx.globalAlpha = cloudOnlyIrNightFloor;
      drawFiltered(outputCtx, irTempCanvas, 'grayscale(1) contrast(1.05)');
      outputCtx.globalAlpha = 1;
    }
    const cloudOnlyIrCanvas = createCloudOnlyIrCanvas(
      visRawData,
      null,
      irRawData,
      1,
      effectiveCloudOnlyIrOpacity,
      cloudOnlyIrNightFloor,
    );
    outputCtx.globalCompositeOperation = 'color';
    outputCtx.drawImage(cloudOnlyIrCanvas, 0, 0);
    outputCtx.globalCompositeOperation = 'source-over';
    outputCtx.globalAlpha = 1;
    return outputCanvas;
  })() : null;
  const hybridCanvas = shouldExportHybrid ? (() => {
    const outputCanvas = composeVisOverlayCanvas(rgbTempCanvas, exportHybridVisOpacity, 'luminosity');
    const outputCtx = outputCanvas.getContext('2d')!;
    if (!visRawData || !rgbRawData || !irRawData) {
      return outputCanvas;
    }

    const { cloudOnlyIrVisMaskWeight, cloudOnlyIrNightFloor, effectiveCloudOnlyIrOpacity } = kindBlendFor('hybrid');
    // The night floor is what keeps IR on unlit clouds through twilight (issue #69); without it this
    // file lost half its IR coverage at dusk while the map kept all of it.
    const cloudOnlyIrCanvas = createCloudOnlyIrCanvas(
      visRawData,
      rgbRawData,
      irRawData,
      cloudOnlyIrVisMaskWeight,
      effectiveCloudOnlyIrOpacity,
      cloudOnlyIrNightFloor,
    );
    outputCtx.globalCompositeOperation = 'color';
    outputCtx.drawImage(cloudOnlyIrCanvas, 0, 0);
    outputCtx.globalCompositeOperation = 'source-over';
    outputCtx.globalAlpha = 1;
    return outputCanvas;
  })() : null;

  /**
   * What the map shows for this kind once the sun is down: raw IR as the base, with VIS
   * `screen`-blended over it where the kind has VIS — the only blend that leaves the IR intact,
   * since VIS is black at night (`.vis-overlay-layer-tiles-on-ir`). Unfiltered IR on purpose: the
   * live base carries no filter, and brightening it is what clipped a quarter of the scene (#71).
   * Where the kind has no IR, the stand-in is GeoColour, drawn as published with no VIS on top.
   */
  const buildNightFallbackCanvas = (kind: ExportKind): HTMLCanvasElement => {
    const blend = kindBlendFor(kind);
    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = width;
    outputCanvas.height = height;
    const outputCtx = outputCanvas.getContext('2d')!;
    if (blend.nightFallbackBase === 'geocolour') {
      if (imgGeocolour) outputCtx.drawImage(imgGeocolour, 0, 0);
      return outputCanvas;
    }
    outputCtx.drawImage(irTempCanvas, 0, 0);
    if (blend.isVisOverlayEnabled && imgVis) {
      outputCtx.globalCompositeOperation = 'screen';
      outputCtx.globalAlpha = blend.currentVisOverlayOpacity;
      drawFiltered(outputCtx, visRawCanvas, `brightness(${visBrightness}) contrast(${visContrast}) saturate(1.05)`);
      outputCtx.globalCompositeOperation = 'source-over';
      outputCtx.globalAlpha = 1;
    }
    return outputCanvas;
  };

  /** Draws borders, departments and cities, and returns the sources of what it drew. */
  const drawOverlays = async (context: CanvasRenderingContext2D, canvasWidth: number, canvasHeight: number): Promise<string[]> => {
    const sources = new Set<string>();
    // Stroke style and width are read from the context, which every caller sets just above.
    const drawGeoJsonFeatures = (geoJsonData: any) => {
      const drawLineString = (coords: any[]) => {
        coords.forEach((coord, index) => {
          const projected = L.CRS.EPSG3857.project(L.latLng(coord[1], coord[0]));
          const xPercentage = (projected.x - sw.x) / (ne.x - sw.x);
          const yPercentage = (ne.y - projected.y) / (ne.y - sw.y);
          const canvasX = xPercentage * canvasWidth;
          const canvasY = yPercentage * canvasHeight;
          if (index === 0) context.moveTo(canvasX, canvasY);
          else context.lineTo(canvasX, canvasY);
        });
      };

      geoJsonData.features?.forEach((feature: any) => {
        if (feature.geometry.type === 'Polygon') {
          feature.geometry.coordinates.forEach(drawLineString);
        } else if (feature.geometry.type === 'MultiPolygon') {
          feature.geometry.coordinates.forEach((polygon: any[]) => {
            polygon.forEach(drawLineString);
          });
        } else if (feature.geometry.type === 'MultiLineString') {
          feature.geometry.coordinates.forEach(drawLineString);
        } else if (feature.geometry.type === 'LineString') {
          drawLineString(feature.geometry.coordinates);
        }
      });

      context.stroke();
    };

    // The raw data, not the map layer: converting a Leaflet layer back to GeoJSON cost a full
    // traversal of every country outline on every frame of an animation.
    const borders = mapOptions.showBorders && bordersData ? await bordersData : null;
    if (borders) {
      const data = borders as any;
      const bordersOpacity = Math.max(0, Math.min(1, mapOptions.bordersOpacity));
      context.save();
      context.strokeStyle = `rgba(255, 255, 255, ${bordersOpacity})`;
      context.lineWidth = Math.max(1, Math.round(canvasWidth / rect.width));
      context.beginPath();
      drawGeoJsonFeatures(data);
      context.restore();
      sources.add('Natural Earth');
    }

    const departments = mapOptions.showFranceDepartments && departmentsData ? await departmentsData : null;
    if (departments) {
      const data = departments as any;
      const departmentsOpacity = Math.max(0, Math.min(1, mapOptions.franceDepartmentsOpacity));
      context.save();
      context.strokeStyle = `rgba(200, 220, 255, ${departmentsOpacity})`;
      context.lineWidth = Math.max(0.5, Math.round(canvasWidth / rect.width) * 0.6);
      context.beginPath();
      drawGeoJsonFeatures(data);
      context.restore();
      sources.add('IGN Admin Express 2026');
    }

    if (mapOptions.showCities) {
      if (cityLoadPromise) {
        await cityLoadPromise;
      }
      const zoom = Math.round(map.getZoom());
      const visibleCities = getVisibleCities(map.getBounds(), zoom);
      const dotRadius = (zoom >= 8 ? 2.5 : zoom >= 6 ? 2 : 1.5) * overlayScale;
      const cityFontSize = Math.round((zoom >= 8 ? 13 : zoom >= 6 ? 12 : 11) * overlayScale);
      context.save();
      context.textAlign = 'left';
      context.textBaseline = 'middle';
      context.shadowColor = 'rgba(0, 0, 0, 0.9)';
      context.shadowBlur = 4 * overlayScale;
      context.font = `${cityFontSize}px ${LABEL_FONT_STACK}`;

      visibleCities.forEach(({ lng, lat, name }) => {
        const projected = L.CRS.EPSG3857.project(L.latLng(lat, lng));
        const xPercentage = (projected.x - sw.x) / (ne.x - sw.x);
        const yPercentage = (ne.y - projected.y) / (ne.y - sw.y);
        const canvasX = xPercentage * canvasWidth;
        const canvasY = yPercentage * canvasHeight;

        if (canvasX >= 0 && canvasX <= canvasWidth && canvasY >= 0 && canvasY <= canvasHeight) {
          context.beginPath();
          context.arc(canvasX, canvasY, dotRadius, 0, Math.PI * 2);
          context.fillStyle = 'rgba(255, 255, 255, 0.95)';
          context.fill();

          context.fillStyle = 'rgba(255, 255, 255, 0.88)';
          context.fillText(name, canvasX + 4 * overlayScale, canvasY);
        }
      });

      context.restore();
      sources.add('Natural Earth');
    }
    return [...sources];
  };

  // What goes over every kind, in the map's order: fires, then the overlays (drawn in `getBlob`,
  // since a blend needs the imagery under it), then borders and cities.
  const overlayCanvas = document.createElement('canvas');
  overlayCanvas.width = width;
  overlayCanvas.height = height;
  const overlayCtx = overlayCanvas.getContext('2d')!;
  const bordersCanvas = document.createElement('canvas');
  bordersCanvas.width = width;
  bordersCanvas.height = height;
  const bordersCtx = bordersCanvas.getContext('2d')!;

  // Fire hotspot pixels are composited into the shared overlay canvas so they show up on every
  // exported kind at once, rather than being tied to a specific ExportKind — matching the live
  // view where the hotspot layer sits on top of whichever base layer combination is active.
  if (fireHotspotEnabled && imgFiretemp) {
    const fireTempCanvas = document.createElement('canvas');
    fireTempCanvas.width = width;
    fireTempCanvas.height = height;
    const fireTempCtx = fireTempCanvas.getContext('2d')!;
    fireTempCtx.drawImage(imgFiretemp, 0, 0);
    const fireData = fireTempCtx.getImageData(0, 0, width, height).data;

    const fireHotspotImage = overlayCtx.createImageData(width, height);
    fireHotspotImage.data.set(
      computeFireHotspotRgba(
        fireData,
        { minRedBlueDiff: fireHotspotMinRedBlueDiff, minBrightness: fireHotspotMinBrightness },
        fireHotspotOpacity,
      ),
    );
    overlayCtx.putImageData(fireHotspotImage, 0, 0);
  }

  const overlaySources = await drawOverlays(bordersCtx, width, height);
  onProgress?.(45);

  const mimeType = imageFormat === 'jpeg' ? 'image/jpeg' : 'image/png';
  const getBlob = async (canvasObj: HTMLCanvasElement, layerType: string, standIn: StandInBadge | null): Promise<Blob> => {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = width;
    tempCanvas.height = height;
    const tempCtx = tempCanvas.getContext('2d')!;

    if (imageFormat === 'jpeg') {
      // JPEG has no alpha channel: fill an opaque background first so any transparent edge
      // (e.g. panned past WMS coverage) doesn't get an inconsistent browser-dependent color.
      tempCtx.fillStyle = '#05070c';
      tempCtx.fillRect(0, 0, width, height);
    }
    tempCtx.drawImage(canvasObj, 0, 0);
    tempCtx.drawImage(overlayCanvas, 0, 0);
    // Above the fires and below the borders and cities, as on the map, each at its map opacity
    // and blend: `multiply` needs the imagery under it, so straight onto this picture.
    overlayImages.forEach((image, index) => {
      if (!image) return;
      const id = wantedOverlays[index];
      tempCtx.globalAlpha = overlayOpacity[id] ?? OVERLAYS[id].defaultOpacity;
      tempCtx.globalCompositeOperation = overlayBlend[id] === 'multiply' ? 'multiply' : 'source-over';
      tempCtx.drawImage(image, 0, 0);
    });
    tempCtx.globalAlpha = 1;
    tempCtx.globalCompositeOperation = 'source-over';
    tempCtx.drawImage(bordersCanvas, 0, 0);
    applyTopInfoBadges(tempCtx, exportUtcLabel, layerType, exportOverlayLocale, overlayScale, fireHotspotEnabled, standIn, drawnOverlays);
    applyWatermark(tempCtx, width, height, exportOverlayLocale, overlayScale, overlaySources);

    return new Promise((resolve, reject) => {
      tempCanvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to generate image blob'));
      }, mimeType, imageFormat === 'jpeg' ? 0.92 : undefined);
    });
  };

  const exportDescriptors: Array<{
    kind: ExportKind;
    badge: string;
    fileBaseName: string;
    sourceCanvas: HTMLCanvasElement;
    /** Rendered as the map's night IR fallback rather than from the kind's own layers. */
    isNightFallback: boolean;
  }> = [];

  requestedKinds.forEach((kind) => {
    // Fog, drawn as GeoColour while it has no image.
    const productImage = kind === 'fog'
      ? (kindBlendFor(kind).baseLayer === 'fog' ? imgFog : imgGeocolour)
      : undefined;
    if (productImage) {
      const productCanvas = document.createElement('canvas');
      productCanvas.width = width;
      productCanvas.height = height;
      productCanvas.getContext('2d')!.drawImage(productImage, 0, 0);
      exportDescriptors.push({
        kind,
        badge: getExportBadge(kind, isHdActive),
        fileBaseName: getExportFileBaseName(kind, isHdActive),
        sourceCanvas: productCanvas,
        isNightFallback: false,
      });
      return;
    }
    if (isNightFallbackKind(kind)) {
      exportDescriptors.push({
        kind,
        badge: getExportBadge(kind, isHdActive),
        fileBaseName: getExportFileBaseName(kind, isHdActive),
        sourceCanvas: buildNightFallbackCanvas(kind),
        isNightFallback: true,
      });
      return;
    }
    if (kind === 'vis' && needsVis) {
      exportDescriptors.push({ kind: 'vis', badge: getExportBadge('vis', isHdActive), fileBaseName: getExportFileBaseName('vis', isHdActive), sourceCanvas: visTempCanvas, isNightFallback: false });
      return;
    }
    if (kind === 'rgb' && needsRgb) {
      exportDescriptors.push({ kind: 'rgb', badge: getExportBadge('rgb', isHdActive), fileBaseName: getExportFileBaseName('rgb', isHdActive), sourceCanvas: rgbTempCanvas, isNightFallback: false });
      return;
    }
    if (kind === 'ir' && needsIr) {
      exportDescriptors.push({ kind: 'ir', badge: getExportBadge('ir', isHdActive), fileBaseName: getExportFileBaseName('ir', isHdActive), sourceCanvas: irTempCanvas, isNightFallback: false });
      return;
    }
    if (kind === 'hd' && rgbHdCanvas) {
      exportDescriptors.push({
        kind: 'hd',
        badge: getExportBadge('hd', isHdActive),
        fileBaseName: getExportFileBaseName('hd', isHdActive),
        sourceCanvas: rgbHdCanvas,
        isNightFallback: false,
      });
      return;
    }
    if (kind === 'sandwich' && sandwichCanvas) {
      exportDescriptors.push({ kind: 'sandwich', badge: getExportBadge('sandwich', isHdActive), fileBaseName: getExportFileBaseName('sandwich', isHdActive), sourceCanvas: sandwichCanvas, isNightFallback: false });
      return;
    }
    if (kind === 'hybrid' && hybridCanvas) {
      exportDescriptors.push({ kind: 'hybrid', badge: getExportBadge('hybrid', isHdActive), fileBaseName: getExportFileBaseName('hybrid', isHdActive), sourceCanvas: hybridCanvas, isNightFallback: false });
    }
  });

  const selectedDescriptors = exportDescriptors;
  const generatedFiles: Array<{
    descriptor: (typeof selectedDescriptors)[number];
    blob: Blob;
  }> = [];
  for (let index = 0; index < selectedDescriptors.length; index += 1) {
    const descriptor = selectedDescriptors[index];
    const nightFallback = descriptor.isNightFallback ? nightFallbackFor(descriptor.kind) : null;
    const standIn: StandInBadge | null = nightFallback
      ? { label: exportOverlayLocale.nightFallbackLabel, value: exportOverlayLocale.nightFallbackValue[nightFallback] }
      : descriptor.kind === 'fog' && fogStandInReason
        ? { label: exportOverlayLocale.fogStandInLabel[fogStandInReason], value: exportOverlayLocale.nightFallbackValue.geocolour }
        : null;
    const blob = await getBlob(descriptor.sourceCanvas, descriptor.badge, standIn);
    generatedFiles.push({ descriptor, blob });
    if (onProgress) {
      onProgress(45 + Math.round(((index + 1) / selectedDescriptors.length) * 45));
    }
  }

  return { width, height, files: generatedFiles };
}

export async function downloadSatellitePack(options: DownloadSatellitePackOptions): Promise<void> {
  const { saveAs } = await import('file-saver');
  const { onProgress, imageFormat = 'png', maxDimension = 4096 } = options;
  const extension = imageFormat === 'jpeg' ? 'jpg' : 'png';

  const { width, height, files: generatedFiles } = await renderSatelliteFrames({
    ...options,
    maxDimension,
  });

  if (generatedFiles.length === 0) {
    return;
  }

  const safeTimeStr = options.currentTime.replace('T', '_').replace(/:/g, '-');
  const resolutionStr = `${width}x${height}`;

  // A single selected export doesn't need a ZIP wrapper — save the image directly.
  if (generatedFiles.length === 1) {
    const { descriptor, blob } = generatedFiles[0];
    saveAs(blob, `${descriptor.fileBaseName}_${resolutionStr}_${safeTimeStr}.${extension}`);
    onProgress?.(100);
    return;
  }

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  generatedFiles.forEach(({ descriptor, blob }, index) => {
    zip.file(`${index + 1}_${descriptor.fileBaseName}_${resolutionStr}_${safeTimeStr}.${extension}`, blob);
  });

  const zipBlob = await zip.generateAsync({ type: 'blob' }, (metadata) => {
    onProgress?.(90 + Math.round((metadata.percent / 100) * 10));
  });
  saveAs(zipBlob, `MTG_SATELLITE_PACK_${resolutionStr}_${safeTimeStr}.zip`);
  onProgress?.(100);
}

/**
 * Renders small, fast preview thumbnails for the given export kinds (same rendering pipeline
 * and blend math as the real export, just at a much smaller `maxDimension`), so the download
 * modal can show what each selected format will actually look like before committing to a
 * full-resolution render.
 */
export async function generateExportPreviews(
  options: Omit<DownloadSatellitePackOptions, 'onProgress' | 'maxDimension' | 'imageFormat'>,
): Promise<Array<{ kind: ExportKind; url: string }>> {
  const { files } = await renderSatelliteFrames({ ...options, maxDimension: 360, compactSources: true });
  return files.map(({ descriptor, blob }) => ({ kind: descriptor.kind, url: URL.createObjectURL(blob) }));
}

type RenderAnimationFramesOptions = Omit<DownloadSatellitePackOptions, 'requestedKinds' | 'currentTime' | 'onProgress'> & {
  frameTimes: string[];
  kind: ExportKind;
  maxDimension: number;
  onFrameProgress?: (fraction: number) => void;
  /** Called once at the end with the timestamps MTG had no scan for, if any. */
  onSkippedFrames?: (times: string[]) => void;
  /** Aborts the sequence between two frames. */
  signal?: AbortSignal;
};

/**
 * Renders one still image per `frameTimes` entry via the same WMS-fetch + composite pipeline as
 * a single still export. Shared by both `exportAnimationGif` and `exportAnimationWebm` — a video
 * export here is a fixed sequence of pre-rendered stills replayed at `fps`, not a live capture of
 * a continuously-redrawing map, since each frame requires its own round-trip to the WMS endpoint.
 */
export async function renderAnimationFrameBlobs(options: RenderAnimationFramesOptions): Promise<Blob[]> {
  const { frameTimes, kind, maxDimension, onFrameProgress, onSkippedFrames, signal, ...shared } = options;
  const frameBlobs: Blob[] = [];
  const skipped: string[] = [];

  // A few frames at a time rather than one by one (OPT-02 in the audit). Measured against the
  // real server, RGB+VIS at 1280 px: a 3 h animation took 52 to 60 s one frame at a time and 16 to
  // 24 s three at a time; a 12 h one 205 s, 104 s two at a time and 85 s three at a time, the rate
  // limit's delays absorbed by the retries. Browsers allow about eight requests per host at once:
  // three frames when a frame needs two layers, two when it needs more.
  const kindLayers = getExportKindLayers(kind);
  const layersPerFrame = [kindLayers.rgb, kindLayers.vis, kindLayers.ir, shared.fireHotspotEnabled].filter(Boolean).length;
  const framesInFlight = Math.min(frameTimes.length, layersPerFrame <= 2 ? 3 : 2);
  const results: Array<Blob | null> = frameTimes.map(() => null);
  const skippedIndexes: number[] = [];
  let nextIndex = 0;
  let finished = 0;
  let failed = false;

  const renderNextFrames = async () => {
    while (!failed && nextIndex < frameTimes.length) {
      // Checked between frames rather than mid-frame: a frame is four parallel GetMap round-trips
      // and a canvas pass, and abandoning one halfway leaves nothing worth keeping anyway. Without
      // this the loop ran to completion after a cancel, and cancelling then relaunching put two
      // full renders on a rate-limited endpoint at once.
      if (signal?.aborted) throw new Error(RENDER_CANCELLED);
      const index = nextIndex;
      nextIndex += 1;
      const time = frameTimes[index];
      let frame;
      try {
        frame = await renderSatelliteFrames({
          ...shared,
          currentTime: time,
          requestedKinds: [kind],
          maxDimension,
          compactSources: true,
        });
      } catch (error) {
        // MTG does not publish every ten-minute slot: a scan can be missing, and GeoServer answers
        // a request for one with `InvalidDimensionValue`. That is an ordinary gap in the archive,
        // not a failure of the export — dropping the frame and carrying on is what the user wants.
        // Aborting instead is what made a twelve-hour animation fail outright around frame 18 of 73
        // while a three-hour one, short enough to miss every gap, always worked.
        if (error instanceof Error && error.message === WMS_TIME_UNAVAILABLE) {
          skippedIndexes.push(index);
          finished += 1;
          onFrameProgress?.(finished / frameTimes.length);
          continue;
        }
        // The other workers stop after their current frame.
        failed = true;
        throw error;
      }

      if (frame.files.length === 0) {
        failed = true;
        throw new Error(`No render output for frame at ${time}`);
      }

      results[index] = frame.files[0].blob;
      finished += 1;
      onFrameProgress?.(finished / frameTimes.length);
    }
  };

  await Promise.all(Array.from({ length: framesInFlight }, renderNextFrames));
  // Frames finish out of order: put them, and the gaps, back in time order.
  results.forEach((blob) => {
    if (blob) frameBlobs.push(blob);
  });
  skippedIndexes.sort((a, b) => a - b).forEach((index) => skipped.push(frameTimes[index]));

  if (frameBlobs.length === 0) {
    throw new Error(WMS_TIME_UNAVAILABLE);
  }
  if (skipped.length > 0) onSkippedFrames?.(skipped);

  return frameBlobs;
}
