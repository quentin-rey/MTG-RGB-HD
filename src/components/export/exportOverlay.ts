import { drawFiltered } from '../canvasFilter';
import { getWatermarkText, type FogStandInReason, type NightFallbackBase, type OverlayId } from '../dualMapViewerShared';
import type { Language } from '../i18n';

/**
 * Fonts for the text drawn onto exported images. A canvas can only use a font the system has or the
 * page has loaded, and this app loads none: the previous "JetBrains Mono" and "Inter" were never
 * available, so badges fell back to the generic monospace, which is a serif Courier on macOS.
 */
const BADGE_FONT_STACK = '"SF Mono", Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';

export const LABEL_FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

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
export type StandInBadge = { label: string; value: string };

export function getExportOverlayLocale(language: Language): ExportOverlayLocale {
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

export function applyWatermark(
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

export function applyTopInfoBadges(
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
