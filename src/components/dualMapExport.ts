import L from 'leaflet';
import { applyPalette, GIFEncoder, nearestColorIndex, quantize } from 'gifenc';

import { drawFiltered } from './canvasFilter';
import {
  computeCloudOnlyIrRgba,
  computeFireHotspotRgba,
  computeLayerBlendState,
  computeLayerFilterValues,
  getExportBadge,
  getExportKindLayers,
  getDrawnOverlays,
  getWatermarkText,
  getExportKindProduct,
  getExportFileBaseName,
  getHdEnhancementProfile,
  getSolarElevation,
  isHdEnhancementActive,
  LAYER_FIRETEMP,
  LAYER_GEOCOLOUR,
  LAYER_FOG,
  getDrawnBaseProduct,
  getFogStandInReason,
  type FogStandInReason,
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
  type NightFallbackBase,
  OVERLAYS,
  type OverlayId,
  type OverlayOpacity,
  type OverlayBlendSettings,
  DEFAULT_RAIN_MINIMUM,
  getOverlayWmsParams,
  WMS_URL_DIRECT,
} from './dualMapViewerShared';
import type { Language } from './i18n';

export type StillImageFormat = 'png' | 'jpeg';

type DownloadSatellitePackOptions = {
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

/** The source format of the RGB and VIS images: see `compactSources`. */
const COMPACT_SOURCE_FORMAT = 'image/vnd.jpeg-png';
const LOSSLESS_SOURCE_FORMAT = 'image/png';

export type GifPaletteMode = 'per-frame' | 'global';
export type GifDitherLevel = 'none' | 'low' | 'medium' | 'high';
export type GifFinalPauseMs = number;

type ExportAnimationGifOptions = Omit<DownloadSatellitePackOptions, 'requestedKinds' | 'currentTime'> & {
  /** Pre-rendered frames, one per `frameTimes` entry. Skips the render pass entirely. */
  frameBlobs?: Blob[];
  frameTimes: string[];
  fps: number;
  kind: ExportKind;
  colorCount?: number;
  paletteMode?: GifPaletteMode;
  ditherLevel?: GifDitherLevel;
  finalPauseMs?: GifFinalPauseMs;
  maxDimension?: number;
  onProgress?: (progress: number) => void;
};

function sampleRgbaPixels(rgba: Uint8ClampedArray, targetPixelCount: number): Uint8Array {
  const pixelCount = Math.max(1, Math.floor(rgba.length / 4));
  const safeTarget = Math.max(1, Math.floor(targetPixelCount));
  const step = Math.max(1, Math.floor(pixelCount / safeTarget));
  const sampled: number[] = [];

  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += step) {
    const offset = pixelIndex * 4;
    sampled.push(rgba[offset], rgba[offset + 1], rgba[offset + 2], rgba[offset + 3]);
  }

  return Uint8Array.from(sampled);
}

function applyPaletteWithDithering(
  rgba: Uint8ClampedArray,
  palette: number[][],
  width: number,
  height: number,
  ditherLevel: GifDitherLevel,
): Uint8Array {
  const ditherStrength = ditherLevel === 'low'
    ? 0.35
    : ditherLevel === 'medium'
      ? 0.6
      : ditherLevel === 'high'
        ? 0.85
        : 0;

  if (ditherStrength <= 0) {
    return applyPalette(rgba, palette, 'rgb565');
  }

  const pixelCount = width * height;
  const working = new Float32Array(pixelCount * 3);
  const indexed = new Uint8Array(pixelCount);

  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    working[j] = rgba[i];
    working[j + 1] = rgba[i + 1];
    working[j + 2] = rgba[i + 2];
  }

  const diffuse = (x: number, y: number, er: number, eg: number, eb: number, weight: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = (y * width + x) * 3;
    working[idx] += er * weight;
    working[idx + 1] += eg * weight;
    working[idx + 2] += eb * weight;
  };

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const idx3 = idx * 3;
      const r = Math.max(0, Math.min(255, working[idx3]));
      const g = Math.max(0, Math.min(255, working[idx3 + 1]));
      const b = Math.max(0, Math.min(255, working[idx3 + 2]));

      const paletteIndex = nearestColorIndex(palette, [r, g, b]);
      indexed[idx] = paletteIndex;

      const selected = palette[paletteIndex] ?? [r, g, b];
      const er = (r - selected[0]) * ditherStrength;
      const eg = (g - selected[1]) * ditherStrength;
      const eb = (b - selected[2]) * ditherStrength;

      diffuse(x + 1, y, er, eg, eb, 7 / 16);
      diffuse(x - 1, y + 1, er, eg, eb, 3 / 16);
      diffuse(x, y + 1, er, eg, eb, 5 / 16);
      diffuse(x + 1, y + 1, er, eg, eb, 1 / 16);
    }
  }

  return indexed;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function applyHdEnhancement(sourceCanvas: HTMLCanvasElement, options: {
  strength: number;
  sharpen: number;
  radius: number;
  localContrast: number;
  highlightProtection: number;
  saturationAdjust: number;
  noiseReduction: number;
  shadowProtection: number;
  preset: HdEnhancementPreset;
}): HTMLCanvasElement {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const safeStrength = Math.max(0, Math.min(1, options.strength));
  if (safeStrength <= 0) {
    return sourceCanvas;
  }

  const profile = getHdEnhancementProfile(options.preset);

  const safeSharpen = Math.max(0, Math.min(1, options.sharpen));
  const safeRadius = Math.max(0.5, Math.min(3, options.radius));
  const safeLocalContrast = Math.max(0, Math.min(1, options.localContrast));
  const safeHighlights = Math.max(0, Math.min(1, options.highlightProtection));
  const safeSaturationAdjust = Math.max(-20, Math.min(30, options.saturationAdjust));
  const safeNoiseReduction = Math.max(0, Math.min(1, options.noiseReduction));
  const safeShadows = Math.max(0, Math.min(1, options.shadowProtection));

  const sourceCtx = sourceCanvas.getContext('2d');
  if (!sourceCtx) {
    return sourceCanvas;
  }

  const inputCanvas = document.createElement('canvas');
  inputCanvas.width = width;
  inputCanvas.height = height;
  const inputCtx = inputCanvas.getContext('2d');
  if (!inputCtx) {
    return sourceCanvas;
  }
  inputCtx.drawImage(sourceCanvas, 0, 0, width, height);

  if (safeNoiseReduction > 0.01) {
    const denoiseCanvas = document.createElement('canvas');
    denoiseCanvas.width = width;
    denoiseCanvas.height = height;
    const denoiseCtx = denoiseCanvas.getContext('2d');
    if (denoiseCtx) {
      drawFiltered(denoiseCtx, sourceCanvas, `blur(${(0.4 + safeNoiseReduction * 1.2).toFixed(2)}px)`);
      inputCtx.globalAlpha = Math.min(0.5, safeNoiseReduction * 0.45);
      inputCtx.drawImage(denoiseCanvas, 0, 0, width, height);
      inputCtx.globalAlpha = 1;
    }
  }

  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = width;
  blurCanvas.height = height;
  const blurCtx = blurCanvas.getContext('2d');
  if (!blurCtx) {
    return sourceCanvas;
  }

  drawFiltered(blurCtx, inputCanvas, `blur(${(safeRadius * (0.85 + safeStrength * 0.55)).toFixed(2)}px)`);

  const sourceData = inputCtx.getImageData(0, 0, width, height);
  const blurData = blurCtx.getImageData(0, 0, width, height);
  const amount = 0.2 + safeStrength * safeSharpen * profile.sharpen * 1.45;
  const contrastAmount = safeStrength * safeLocalContrast * profile.contrast;
  const highlightAmount = safeStrength * safeHighlights;
  const shadowAmount = safeStrength * safeShadows;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    return sourceCanvas;
  }

  const outData = outCtx.createImageData(width, height);
  for (let i = 0; i < sourceData.data.length; i += 4) {
    const sr = sourceData.data[i];
    const sg = sourceData.data[i + 1];
    const sb = sourceData.data[i + 2];
    const sa = sourceData.data[i + 3];
    const br = blurData.data[i];
    const bg = blurData.data[i + 1];
    const bb = blurData.data[i + 2];

    let rr = sr + (sr - br) * amount;
    let gg = sg + (sg - bg) * amount;
    let bb2 = sb + (sb - bb) * amount;

    if (contrastAmount > 0) {
      const contrastFactor = 1 + contrastAmount * 0.45;
      rr = (rr - 128) * contrastFactor + 128;
      gg = (gg - 128) * contrastFactor + 128;
      bb2 = (bb2 - 128) * contrastFactor + 128;
    }

    const luma = (0.299 * rr + 0.587 * gg + 0.114 * bb2) / 255;
    if (highlightAmount > 0 && luma > 0.72) {
      const rolloff = ((luma - 0.72) / 0.28) * highlightAmount * 0.32;
      rr -= rr * rolloff;
      gg -= gg * rolloff;
      bb2 -= bb2 * rolloff;
    }
    if (shadowAmount > 0 && luma < 0.3) {
      const lift = ((0.3 - luma) / 0.3) * shadowAmount * 22;
      rr += lift;
      gg += lift;
      bb2 += lift;
    }

    outData.data[i] = clampByte(rr);
    outData.data[i + 1] = clampByte(gg);
    outData.data[i + 2] = clampByte(bb2);
    outData.data[i + 3] = sa;
  }

  outCtx.putImageData(outData, 0, 0);

  const gradeCanvas = document.createElement('canvas');
  gradeCanvas.width = width;
  gradeCanvas.height = height;
  const gradeCtx = gradeCanvas.getContext('2d');
  if (!gradeCtx) {
    return outCanvas;
  }
  const saturation = 100 + safeSaturationAdjust * safeStrength * profile.saturation;
  const postContrast = 100 + contrastAmount * 16 + amount * 6;
  drawFiltered(
    gradeCtx,
    outCanvas,
    `saturate(${Math.max(70, Math.min(150, saturation)).toFixed(0)}%) contrast(${Math.max(90, Math.min(150, postContrast)).toFixed(0)}%)`,
  );

  return gradeCanvas;
}

/**
 * Fonts for the text drawn onto exported images. A canvas can only use a font the system has or the
 * page has loaded, and this app loads none: the previous "JetBrains Mono" and "Inter" were never
 * available, so badges fell back to the generic monospace, which is a serif Courier on macOS.
 */
const BADGE_FONT_STACK = '"SF Mono", Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';
const LABEL_FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

type ExportOverlayLocale = {
  watermarkText: string;
  layerLabelSingle: string;
  layerLabelPlural: string;
  dateUtcLabel: string;
  fireHotspotSuffix: string;
  overlaySuffix: Record<OverlayId, string>;
  nightFallbackLabel: string;
  nightFallbackValue: Record<NightFallbackBase, string>;
  fogStandInLabel: Record<FogStandInReason, string>;
};

/** The third badge: why the pixels are not what the layer badge names. */
type StandInBadge = { label: string; value: string };

function getExportOverlayLocale(language: Language): ExportOverlayLocale {
  if (language === 'en') {
    return {
      watermarkText: 'Source: EUMETSAT / MTG | MTG-RGB-HD',
      layerLabelSingle: 'LAYER',
      layerLabelPlural: 'LAYERS',
      dateUtcLabel: 'UTC DATE',
      fireHotspotSuffix: 'FIRE',
      overlaySuffix: { precipitation: 'RAIN', lightning: 'LIGHTNING' },
      nightFallbackLabel: 'SUN BELOW HORIZON',
      nightFallbackValue: { ir: 'SHOWN IN IR 10.5', geocolour: 'SHOWN IN GEOCOLOUR' },
      fogStandInLabel: { day: 'SUN ABOVE HORIZON', unpublished: 'NO FOG IMAGE' },
    };
  }

  return {
    watermarkText: 'Sources: EUMETSAT / MTG | MTG-RGB-HD',
    layerLabelSingle: 'COUCHE',
    layerLabelPlural: 'COUCHES',
    dateUtcLabel: 'DATE UTC',
    fireHotspotSuffix: 'FEUX',
    overlaySuffix: { precipitation: 'PLUIE', lightning: 'FOUDRE' },
    nightFallbackLabel: 'SOLEIL SOUS L\'HORIZON',
    nightFallbackValue: { ir: 'AFFICHÉ EN IR 10.5', geocolour: 'AFFICHÉ EN GEOCOLOUR' },
    fogStandInLabel: { day: 'SOLEIL AU-DESSUS DE L\'HORIZON', unpublished: 'PAS D\'IMAGE BROUILLARD' },
  };
}

function applyWatermark(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  locale: ExportOverlayLocale,
  scale: number,
  overlaySources: string[],
) {
  const text = getWatermarkText(locale.watermarkText, overlaySources);
  const horizontalPadding = 12 * scale;
  const badgeHeight = 28 * scale;
  const margin = 10 * scale;

  context.save();
  context.font = `600 ${Math.round(11 * scale)}px ${BADGE_FONT_STACK}`;
  const badgeWidth = Math.ceil(context.measureText(text).width + horizontalPadding * 2);
  const left = width - badgeWidth - margin;
  const top = height - badgeHeight - margin;

  drawGlassPanel(context, left, top, badgeWidth, badgeHeight, 0);

  context.fillStyle = 'rgba(245, 250, 255, 0.96)';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  context.fillText(text, width - margin - horizontalPadding, top + badgeHeight / 2 + 0.5);
  context.restore();
}

function drawRoundedRectPath(
  context: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  height: number,
  radius: number,
) {
  const maxRadius = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(left + maxRadius, top);
  context.lineTo(left + width - maxRadius, top);
  context.quadraticCurveTo(left + width, top, left + width, top + maxRadius);
  context.lineTo(left + width, top + height - maxRadius);
  context.quadraticCurveTo(left + width, top + height, left + width - maxRadius, top + height);
  context.lineTo(left + maxRadius, top + height);
  context.quadraticCurveTo(left, top + height, left, top + height - maxRadius);
  context.lineTo(left, top + maxRadius);
  context.quadraticCurveTo(left, top, left + maxRadius, top);
  context.closePath();
}

function drawGlassPanel(
  context: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  height: number,
  radius: number,
) {
  const sourceCanvas = context.canvas as HTMLCanvasElement;

  context.save();
  drawRoundedRectPath(context, left, top, width, height, radius);
  context.clip();

  drawFiltered(context, sourceCanvas, 'blur(7px) saturate(105%)', { left, top, width, height });

  const tintGradient = context.createLinearGradient(0, top, 0, top + height);
  tintGradient.addColorStop(0, 'rgba(20, 30, 42, 0.42)');
  tintGradient.addColorStop(1, 'rgba(12, 20, 30, 0.56)');
  context.fillStyle = tintGradient;
  context.fillRect(left, top, width, height);

  context.restore();

  drawRoundedRectPath(context, left + 0.5, top + 0.5, width - 1, height - 1, radius - 0.5);
  context.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  context.stroke();

  drawRoundedRectPath(context, left + 1.5, top + 1.5, width - 3, height - 3, Math.max(0, radius - 1.5));
  context.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  context.stroke();
}

function drawInfoBadge(
  context: CanvasRenderingContext2D,
  left: number,
  top: number,
  label: string,
  value: string,
  scale: number,
) {
  const horizontalPadding = 11 * scale;
  const labelLineHeight = 11 * scale;
  const valueLineHeight = 16 * scale;
  const verticalPaddingTop = 7 * scale;
  const verticalGap = 4 * scale;
  const verticalPaddingBottom = 8 * scale;
  const height = verticalPaddingTop + labelLineHeight + verticalGap + valueLineHeight + verticalPaddingBottom;

  context.save();
  context.font = `600 ${Math.round(10 * scale)}px ${BADGE_FONT_STACK}`;
  const labelWidth = context.measureText(label).width;
  context.font = `700 ${Math.round(14 * scale)}px ${BADGE_FONT_STACK}`;
  const valueWidth = context.measureText(value).width;
  const width = Math.ceil(Math.max(labelWidth, valueWidth) + horizontalPadding * 2 + 2 * scale);

  drawGlassPanel(context, left, top, width, height, 0);

  context.textAlign = 'left';
  context.textBaseline = 'top';
  context.fillStyle = 'rgba(220, 238, 252, 0.9)';
  context.font = `600 ${Math.round(10 * scale)}px ${BADGE_FONT_STACK}`;
  context.fillText(label, left + horizontalPadding, top + verticalPaddingTop);

  context.fillStyle = 'rgba(250, 252, 255, 0.98)';
  context.font = `700 ${Math.round(14 * scale)}px ${BADGE_FONT_STACK}`;
  context.fillText(value, left + horizontalPadding, top + verticalPaddingTop + labelLineHeight + verticalGap);
  context.restore();

  return { width, height };
}

function applyTopInfoBadges(
  context: CanvasRenderingContext2D,
  utcLabel: string,
  layerType: string,
  locale: ExportOverlayLocale,
  scale: number,
  fireHotspotEnabled: boolean,
  standIn: StandInBadge | null,
  drawnOverlays: readonly OverlayId[] = [],
) {
  const left = 10 * scale;
  const top = 10 * scale;
  const gap = 8 * scale;
  // Fire hotspots are baked into every exported kind (not tied to a specific ExportKind — see the
  // compositing step in renderSatelliteFrames), so this is folded into the existing LAYER badge
  // value (e.g. "RGB+VIS+FEUX") rather than a separate badge — it reads as one more layer in the
  // composite, which is what it actually is on the rendered pixels.
  // Overlays read the same way, in drawing order: "RGB+VIS+FEUX+FOUDRE".
  const displayLayerType = [
    layerType,
    ...(fireHotspotEnabled ? [locale.fireHotspotSuffix] : []),
    ...drawnOverlays.map((id) => locale.overlaySuffix[id]),
  ].join('+');
  const layerLabel = displayLayerType.includes('+') ? locale.layerLabelPlural : locale.layerLabelSingle;

  const layerBadge = drawInfoBadge(context, left, top, layerLabel, displayLayerType, scale);
  const dateBadge = drawInfoBadge(context, left + layerBadge.width + gap, top, locale.dateUtcLabel, utcLabel, scale);
  // The layer badge still names what was asked for; this one says why the pixels are IR or
  // GeoColour instead. Without it, an "RGB" file that plainly shows infrared would read as a
  // rendering bug.
  if (standIn) {
    drawInfoBadge(
      context,
      left + layerBadge.width + gap + dateBadge.width + gap,
      top,
      standIn.label,
      standIn.value,
      scale,
    );
  }
}

function buildWmsUrl(
  layer: string,
  style: string,
  bbox: string,
  width: number,
  height: number,
  isoTime: string,
  format: string = LOSSLESS_SOURCE_FORMAT,
  extraParams: Record<string, string> = {},
) {
  const extra = Object.entries(extraParams).map(([key, value]) => `&${key}=${encodeURIComponent(value)}`).join('');
  return `${WMS_URL_DIRECT}?service=WMS&request=GetMap&layers=${encodeURIComponent(layer)}&styles=${encodeURIComponent(style)}&format=${format}&transparent=true&version=1.1.1&srs=EPSG:3857&bbox=${bbox}&width=${width}&height=${height}&time=${encodeURIComponent(isoTime)}${extra}`;
}

/**
 * Loads a tile the export pipeline can actually read back. Every canvas step here — compositing,
 * the HD enhancement pass, `toBlob` — needs pixel access, which the browser only grants for
 * cross-origin images served with CORS headers.
 *
 * When the load fails, the same URL is retried *without* `crossOrigin`. If that succeeds, the
 * image is perfectly reachable and merely unreadable, i.e. the server dropped its CORS header —
 * a completely different problem from a network failure, and one the user can do nothing about.
 * Distinguishing the two is what lets the UI stop blaming the user's connection for an upstream
 * misconfiguration.
 */
export const WMS_CORS_BLOCKED = 'wms-cors-blocked';

function isReachableWithoutCors(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = new Image();
    probe.onload = () => resolve(true);
    probe.onerror = () => resolve(false);
    probe.src = url;
  });
}

/**
 * Backoff for a GetMap that failed to load. GeoServer answers `x-rate-limit-limit: 20` with
 * "Delay excess requests 1000ms", and a 73-frame animation asks for up to four layers per frame:
 * sustained long enough, one of those requests eventually comes back empty. Without a retry a
 * single such miss rejected the whole render and threw away every frame already produced — a 12h
 * sequence failed around frame 18 of 73, reproducibly.
 *
 * Jittered for the same reason the tile retries are (PR #81): identical delays across the four
 * layers of a frame just rebuild the burst that caused the failure.
 */
const IMAGE_RETRY_DELAYS_MS = [600, 1800, 4500];
const IMAGE_RETRY_JITTER = 0.4;

function loadImageOnce(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load: ${url}`));
    img.src = url;
  });
}

/** The slot exists in the request but not in the archive — see `WMS_TIME_UNAVAILABLE`. */
export const WMS_TIME_UNAVAILABLE = 'wms-time-unavailable';

/**
 * An `<img>` that fails tells you nothing about why. GeoServer in particular answers a request for
 * a timestamp it has no scan for with **HTTP 200** and a `ServiceExceptionReport` XML body, which
 * an image element can only report as a generic error — so a perfectly ordinary gap in the archive
 * was indistinguishable from the network being down.
 */
async function diagnoseImageFailure(url: string): Promise<'cors' | 'time' | 'network'> {
  try {
    const response = await fetch(url);
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('xml')) {
      const body = await response.text();
      if (body.includes('InvalidDimensionValue') || body.includes('ServiceException')) return 'time';
    }
    return 'network';
  } catch {
    // `fetch` refused where the image element got far enough to fire `onerror`: either the CORS
    // header is gone or the endpoint is unreachable. The no-CORS probe separates the two.
    return await isReachableWithoutCors(url) ? 'cors' : 'network';
  }
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  for (let attempt = 0; attempt <= IMAGE_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await loadImageOnce(url);
    } catch {
      const cause = await diagnoseImageFailure(url);
      // Neither of these clears up by asking again.
      if (cause === 'cors') throw new Error(WMS_CORS_BLOCKED);
      if (cause === 'time') throw new Error(WMS_TIME_UNAVAILABLE);
      if (attempt === IMAGE_RETRY_DELAYS_MS.length) break;
      const base = IMAGE_RETRY_DELAYS_MS[attempt];
      const spread = base * IMAGE_RETRY_JITTER;
      const delay = base + (Math.random() * 2 - 1) * spread;
      await new Promise((resolve) => window.setTimeout(resolve, Math.max(0, delay)));
    }
  }

  throw new Error(`Failed to load: ${url}`);
}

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
export const RENDER_CANCELLED = 'render-cancelled';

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

export async function exportAnimationGif(options: ExportAnimationGifOptions): Promise<Blob> {
  const {
    frameBlobs: providedFrameBlobs,
    frameTimes,
    fps,
    kind,
    onProgress,
    colorCount = 128,
    paletteMode = 'per-frame',
    ditherLevel = 'none',
    finalPauseMs = 0,
    maxDimension = 1280,
    ...shared
  } = options;

  if (frameTimes.length === 0) {
    throw new Error('No frame times provided for GIF export');
  }

  const frameDelay = Math.max(40, Math.round(1000 / Math.max(1, fps)));
  const safeFinalPauseMs = Math.max(100, Math.min(2000, Math.round(finalPauseMs / 100) * 100));
  const gif = GIFEncoder();
  const scratchCanvas = document.createElement('canvas');
  const scratchCtx = scratchCanvas.getContext('2d');
  if (!scratchCtx) {
    throw new Error('Cannot create GIF rendering context');
  }

  let targetWidth = 0;
  let targetHeight = 0;
  // Frames the caller already holds — the in-app animation keeps its rendered sequence, so
  // downloading what is on screen costs an encode rather than a full re-render (issue #78).
  const frameBlobs = providedFrameBlobs ?? await renderAnimationFrameBlobs({
    ...shared,
    frameTimes,
    kind,
    maxDimension,
    onFrameProgress: (fraction) => onProgress?.(Math.round(fraction * 45)),
  });

  if (frameBlobs.length === 0) {
    throw new Error('No rendered frames available for GIF export');
  }

  const safeColorCount = Math.max(16, Math.min(256, Math.round(colorCount)));
  let globalPalette: number[][] | null = null;

  const firstFrameBitmap = await createImageBitmap(frameBlobs[0]);
  targetWidth = firstFrameBitmap.width;
  targetHeight = firstFrameBitmap.height;
  scratchCanvas.width = targetWidth;
  scratchCanvas.height = targetHeight;
  firstFrameBitmap.close();

  if (paletteMode === 'global') {
    const sampledChunks: Uint8Array[] = [];
    const maxSampledPixels = 240000;
    const targetPixelsPerFrame = Math.max(4000, Math.round(maxSampledPixels / frameBlobs.length));

    for (let index = 0; index < frameBlobs.length; index += 1) {
      const frameBitmap = await createImageBitmap(frameBlobs[index]);
      scratchCtx.clearRect(0, 0, targetWidth, targetHeight);
      scratchCtx.drawImage(frameBitmap, 0, 0, targetWidth, targetHeight);
      const rgba = scratchCtx.getImageData(0, 0, targetWidth, targetHeight).data;
      sampledChunks.push(sampleRgbaPixels(rgba, targetPixelsPerFrame));
      frameBitmap.close();

      if (onProgress) {
        const samplingProgress = Math.round(((index + 1) / frameBlobs.length) * 15);
        onProgress(45 + samplingProgress);
      }
    }

    const sampledLength = sampledChunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const sampledData = new Uint8Array(sampledLength);
    let cursor = 0;
    sampledChunks.forEach((chunk) => {
      sampledData.set(chunk, cursor);
      cursor += chunk.length;
    });

    globalPalette = quantize(sampledData, safeColorCount, { format: 'rgb565' });
  }

  for (let index = 0; index < frameBlobs.length; index += 1) {
    const frameBitmap = await createImageBitmap(frameBlobs[index]);

    if (frameBitmap.width !== targetWidth || frameBitmap.height !== targetHeight) {
      frameBitmap.close();
      throw new Error('Inconsistent frame size during GIF export');
    }

    scratchCtx.clearRect(0, 0, targetWidth, targetHeight);
    scratchCtx.drawImage(frameBitmap, 0, 0, targetWidth, targetHeight);
    const rgba = scratchCtx.getImageData(0, 0, targetWidth, targetHeight).data;
    const palette = globalPalette ?? quantize(rgba, safeColorCount, { format: 'rgb565' });
    const indexedPixels = applyPaletteWithDithering(rgba, palette, targetWidth, targetHeight, ditherLevel);

    gif.writeFrame(indexedPixels, targetWidth, targetHeight, {
      palette: globalPalette ? (index === 0 ? palette : undefined) : palette,
      delay: index === frameBlobs.length - 1 ? frameDelay + safeFinalPauseMs : frameDelay,
      repeat: index === 0 ? 0 : undefined,
    });

    frameBitmap.close();

    if (onProgress) {
      const encodeProgress = Math.round(((index + 1) / frameBlobs.length) * 40);
      onProgress(60 + encodeProgress);
    }
  }

  gif.finish();
  // Wrapped in `new Uint8Array(...)` to guarantee a plain-ArrayBuffer-backed view: gifenc's own
  // type shim declares `bytesView()` as a generic Uint8Array, which TS's DOM lib no longer
  // accepts as a BlobPart (BlobPart requires the buffer can't be a SharedArrayBuffer).
  return new Blob([new Uint8Array(gif.bytesView())], { type: 'image/gif' });
}

type ExportAnimationWebmOptions = Omit<DownloadSatellitePackOptions, 'requestedKinds' | 'currentTime' | 'imageFormat'> & {
  /** Pre-rendered frames, one per `frameTimes` entry. Skips the render pass entirely. */
  frameBlobs?: Blob[];
  frameTimes: string[];
  fps: number;
  kind: ExportKind;
  quality?: number;
  maxDimension?: number;
  onProgress?: (progress: number) => void;
};

const WEBM_MIME_CANDIDATES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

function pickSupportedWebmMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return WEBM_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
}

/**
 * Records the same frame sequence used by `exportAnimationGif` as a WebM video via
 * `MediaRecorder` + `canvas.captureStream()`, instead of GIF-encoding it. Frames are rendered
 * up front (0-45% progress, same WMS pipeline as the GIF export) then replayed into a canvas at
 * `fps`, one `MediaRecorder` chunk per browser-driven capture interval (45-100%). Throws if the
 * browser has no WebM `MediaRecorder` support at all (notably some Safari versions).
 *
 * Frames are rendered as opaque JPEG (`imageFormat: 'jpeg'`), not PNG like the GIF export: PNG
 * frames keep an alpha channel wherever the map is panned past WMS coverage, and VP8/VP9 has no
 * alpha channel — compositing a transparent frame onto the canvas without first clearing to an
 * opaque color would let stale pixels from the previous frame show through at those edges.
 */
export async function exportAnimationWebm(options: ExportAnimationWebmOptions): Promise<Blob> {
  const {
    frameBlobs: providedFrameBlobs,
    frameTimes,
    fps,
    kind,
    onProgress,
    quality = 0.8,
    maxDimension = 1280,
    ...shared
  } = options;

  if (frameTimes.length === 0) {
    throw new Error('No frame times provided for WebM export');
  }

  const mimeType = pickSupportedWebmMimeType();
  if (!mimeType) {
    throw new Error('webm-unsupported');
  }

  // Frames the caller already holds — same contract as the GIF export, so downloading the
  // animation on screen costs an encode rather than a second pass over the WMS endpoint.
  const frameBlobs = providedFrameBlobs ?? await renderAnimationFrameBlobs({
    ...shared,
    frameTimes,
    kind,
    maxDimension,
    imageFormat: 'jpeg',
    onFrameProgress: (fraction) => onProgress?.(Math.round(fraction * 45)),
  });

  const firstBitmap = await createImageBitmap(frameBlobs[0]);
  const targetWidth = firstBitmap.width;
  const targetHeight = firstBitmap.height;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    firstBitmap.close();
    throw new Error('Cannot create WebM rendering context');
  }
  ctx.drawImage(firstBitmap, 0, 0);
  firstBitmap.close();

  const safeQuality = Math.max(0, Math.min(1, quality));
  const videoBitsPerSecond = Math.round(1_000_000 + safeQuality * 7_000_000);
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start();

  const frameDelayMs = Math.max(1, Math.round(1000 / Math.max(1, fps)));
  for (let index = 0; index < frameBlobs.length; index += 1) {
    const frameBitmap = await createImageBitmap(frameBlobs[index]);
    ctx.clearRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(frameBitmap, 0, 0, targetWidth, targetHeight);
    frameBitmap.close();

    if (onProgress) {
      onProgress(45 + Math.round(((index + 1) / frameBlobs.length) * 50));
    }

    await new Promise((resolve) => setTimeout(resolve, frameDelayMs));
  }

  recorder.stop();
  await stopped;
  // The canvas capture track keeps running until stopped, holding the canvas it draws from.
  stream.getTracks().forEach((track) => track.stop());
  onProgress?.(100);
  return new Blob(chunks, { type: 'video/webm' });
}