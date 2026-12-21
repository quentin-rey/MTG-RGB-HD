import { WMS_URL_DIRECT } from './dualMapViewerShared';

/** The source format of an export's RGB and VIS images: see `compactSources`. */
export const COMPACT_SOURCE_FORMAT = 'image/vnd.jpeg-png';
export const LOSSLESS_SOURCE_FORMAT = 'image/png';

/** A GetMap URL, for the map's canvas tiles and the export alike. `bbox` is in EPSG:3857. */
export function buildWmsUrl(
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
