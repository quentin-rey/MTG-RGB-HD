import L from 'leaflet';

import {
  getOverlayWmsParams,
  type LayerBlendState,
  LAYER_GEOCOLOUR,
  LAYER_FOG,
  LAYER_IR,
  OVERLAY_IDS,
  OVERLAYS,
  type OverlayId,
  LAYER_RGB,
  LAYER_VIS,
  WMS_URL_DIRECT,
  type IrStyle,
} from '../dualMapViewerShared';

export const createSecondaryBaseLayer = (
  base: LayerBlendState['baseLayer'],
  isoTime: string,
  nextIrStyle: IrStyle,
) => {
  // Every mode showing a raw IR base at night renders it identically — it is the same data, so
  // it should look the same. VIS+IR used to get its own brightened class, to match the
  // brightness of the cloud-only composite it stands in for. It matched the *average* and blew
  // out the highlights doing it: 23% of the scene clipped to pure white against 0.7% for the
  // very same imagery in RGB+VIS+IR or standalone IR, which destroys exactly the cold-cloud-top
  // detail IR is read for (issue #71).
  // A standalone product gets no filter class: it is shown as published.
  const className = base === 'rgb'
    ? 'rgb-layer-tiles'
    : base === 'ir'
      ? 'ir-base-layer-tiles'
      : base === 'geocolour'
        ? 'geocolour-layer-tiles'
        : base === 'fog'
          ? 'fog-layer-tiles'
          : 'vis-layer-tiles';
  const layer = base === 'rgb'
    ? LAYER_RGB
    : base === 'ir'
      ? LAYER_IR
      : base === 'geocolour'
        ? LAYER_GEOCOLOUR
        : base === 'fog'
          ? LAYER_FOG
          : LAYER_VIS;
  return L.tileLayer.wms(WMS_URL_DIRECT, {
    layers: layer,
    styles: base === 'ir' ? nextIrStyle : '',
    format: 'image/png',
    transparent: true,
    attribution: '© EUMETSAT',
    time: isoTime,
    keepBuffer: 2,
    updateWhenIdle: true,
    className,
    zIndex: 200,
  } as any);
};

export const createVisOverlayLayer = (
  isoTime: string,
  isHybridVariant: boolean,
  isVisOnIrVariant: boolean,
  isRgbVisOnlyVariant: boolean,
) => {
  const visOverlayClass = isHybridVariant
    ? 'vis-overlay-layer-tiles-hybrid'
    : isVisOnIrVariant
      ? 'vis-overlay-layer-tiles-on-ir'
      : isRgbVisOnlyVariant
        ? 'vis-overlay-layer-tiles-rgb-hd'
        : 'vis-overlay-layer-tiles';

  return L.tileLayer.wms(WMS_URL_DIRECT, {
    layers: LAYER_VIS,
    format: 'image/png',
    transparent: true,
    time: isoTime,
    keepBuffer: 2,
    updateWhenIdle: true,
    className: `${visOverlayClass} transition-opacity duration-500 ease-in-out`,
    opacity: 0,
    zIndex: 290,
  } as any);
};

export const createIrOverlayLayer = (isoTime: string, nextIrStyle: IrStyle) => {
  return L.tileLayer.wms(WMS_URL_DIRECT, {
    layers: LAYER_IR,
    styles: nextIrStyle,
    format: 'image/png',
    transparent: true,
    time: isoTime,
    keepBuffer: 2,
    updateWhenIdle: true,
    className: 'ir-overlay-layer-tiles transition-opacity duration-500 ease-in-out',
    opacity: 0,
    zIndex: 330,
  } as any);
};

export const createIrFallbackBaseLayer = (isoTime: string, nextIrStyle: IrStyle) => {
  return L.tileLayer.wms(WMS_URL_DIRECT, {
    layers: LAYER_IR,
    styles: nextIrStyle,
    format: 'image/png',
    transparent: true,
    attribution: '© EUMETSAT',
    time: isoTime,
    keepBuffer: 2,
    updateWhenIdle: true,
    className: 'ir-fallback-base-layer-tiles',
    zIndex: 220,
    opacity: 0,
  } as any);
};

// Above the fire layer (340) and below the borders and cities, which live in the overlay pane.
// Always PNG: `image/vnd.jpeg-png` can come back as an opaque JPEG, which for a layer empty
// almost everywhere would hide the whole map.
export const createOverlayLayer = (id: OverlayId, isoTime: string, opacity: number, minimum: number) => L.tileLayer.wms(WMS_URL_DIRECT, {
  // Rain's threshold style goes as a WMS parameter, so it is in every tile URL, the prewarm's
  // included, and `setParams` changes it like the time.
  ...getOverlayWmsParams(id, minimum),
  layers: OVERLAYS[id].wmsLayer,
  styles: '',
  format: 'image/png',
  transparent: true,
  time: isoTime,
  keepBuffer: 2,
  updateWhenIdle: true,
  className: `overlay-layer-tiles overlay-${id}-layer-tiles`,
  zIndex: 350 + OVERLAY_IDS.indexOf(id),
  opacity,
} as any);
