import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  ARCHIVE_START,
  clampAdjustment,
  computeHdPreviewBoost,
  computeLayerBlendState,
  computeLayerFilterValues,
  decodeLineDataset,
  DEFAULT_ACTIVE_LAYERS,
  getAvailableExportKindsFromLayers,
  getRenderedLayers,
  getRenderedWmsLayers,
  getWatermarkText,
  LAYER_GEOCOLOUR,
  LAYER_LIGHTNING,
  LAYER_PRECIPITATION,
  NO_LAYERS,
  floorToTenMinutes,
  getDrawnOverlays,
  isOverlayAvailableAt,
  sanitizeOverlays,
  sanitizeOverlayOpacity,
  sanitizeOverlayBlend,
  estimateCityLabelBox,
  labelBoxesOverlap,
  sanitizeRainMinimum,
  buildRainSld,
  getOverlayWmsParams,
  RAIN_CLASSES,
  RAIN_MINIMUM_STEPS,
  sanitizeBaseProduct,
  getFogStandInReason,
  pickFogLatestTime,
  getDrawnBaseProduct,
  getExportKindProduct,
  LAYER_FOG,
  NIGHT_ELEVATION,
  getDefaultExportKinds,
  isHdEnhancementActive,
  NO_HD_PREVIEW,
  RGB_SATURATION_CEILING,
  sanitizeActiveLayers,
  sanitizeMapOptions,
  sanitizeUtcDateValue,
  sanitizeUtcMinuteValue,
  type ActiveLayers,
  type MapOptions,
} from './dualMapViewerShared';

describe('sanitizeActiveLayers', () => {
  it('keeps a valid combination', () => {
    expect(sanitizeActiveLayers({ rgb: false, vis: true, ir: true })).toEqual({ rgb: false, vis: true, ir: true });
  });

  // `null` in storage used to crash the app on every reload.
  it.each([null, undefined, 'rgb', 42, [], {}, { rgb: 'yes', vis: 1 }, { rgb: false, vis: false, ir: false }])(
    'falls back to the default layers for %j',
    (input) => {
      expect(sanitizeActiveLayers(input)).toEqual(DEFAULT_ACTIVE_LAYERS);
    },
  );

  it('returns a copy, never the shared default object', () => {
    expect(sanitizeActiveLayers(null)).not.toBe(DEFAULT_ACTIVE_LAYERS);
  });
});

describe('sanitizeMapOptions', () => {
  const defaults: MapOptions = {
    bordersOpacity: 0.6,
    cityDensity: 1,
    franceDepartmentsOpacity: 0.4,
    showBorders: true,
    showCities: false,
    showFranceDepartments: false,
  };

  it.each([null, 'x', 7])('returns the defaults for %j', (input) => {
    expect(sanitizeMapOptions(input, defaults)).toEqual(defaults);
  });

  it('clamps numbers, ignores wrong types and keeps valid values', () => {
    expect(sanitizeMapOptions({
      bordersOpacity: 4,
      cityDensity: -1,
      franceDepartmentsOpacity: 'abc',
      showBorders: 'false',
      showCities: true,
    }, defaults)).toEqual({ ...defaults, bordersOpacity: 1, cityDensity: 0.2, showCities: true });
  });
});

describe('UTC date and time values', () => {
  it('accepts a real slot inside the archive', () => {
    expect(sanitizeUtcMinuteValue('2026-12-19T12:00')).toBe('2026-12-19T12:00');
    expect(sanitizeUtcMinuteValue(ARCHIVE_START)).toBe(ARCHIVE_START);
    expect(sanitizeUtcDateValue('2026-02-28')).toBe('2026-02-28');
  });

  // The pattern alone lets these through, and Date silently rolls them into another day.
  it.each(['2026-02-31T12:00', '2026-12-19T25:00', '2026-12-19T12:99'])('rejects the impossible instant %s', (value) => {
    expect(sanitizeUtcMinuteValue(value)).toBeNull();
  });

  it.each([null, 12, '', '2026-12-19', '2026-12-19 12:00', '2026-12-19T12:00:00', '2024-09-23T01:50'])(
    'rejects %j',
    (value) => {
      expect(sanitizeUtcMinuteValue(value)).toBeNull();
    },
  );

  it.each([null, '2026-02-30', '2024-09-22', '19-12-2026'])('rejects the date %j', (value) => {
    expect(sanitizeUtcDateValue(value)).toBeNull();
  });
});

describe('clampAdjustment', () => {
  it('keeps values within the slider range', () => {
    expect(clampAdjustment('visBrightness', 99)).toBe(1.8);
    expect(clampAdjustment('rgbSaturation', 0)).toBe(0.5);
    expect(clampAdjustment('visContrast', 1.3)).toBe(1.3);
  });
});

const COMBINATIONS: Array<[string, ActiveLayers]> = [
  ['RGB', { rgb: true, vis: false, ir: false }],
  ['VIS', { rgb: false, vis: true, ir: false }],
  ['IR', { rgb: false, vis: false, ir: true }],
  ['RGB+VIS', { rgb: true, vis: true, ir: false }],
  ['RGB+IR', { rgb: true, vis: false, ir: true }],
  ['VIS+IR', { rgb: false, vis: true, ir: true }],
  ['RGB+VIS+IR', { rgb: true, vis: true, ir: true }],
];

const blend = (activeLayers: ActiveLayers, solarElevation: number) => computeLayerBlendState({
  activeLayers,
  rgbHdOpacity: 0.6,
  sandwichOpacity: 0.4,
  autoReduceVisAtNight: true,
  solarElevation,
});

describe('computeLayerBlendState', () => {
  // Below 1.5° every combination with RGB or VIS gets a stand-in, since those layers are black at
  // night (#71): GeoColour without IR, raw IR with it. IR alone already is IR.
  it.each(COMBINATIONS)('%s switches to its night stand-in exactly below 1.5°', (_name, layers) => {
    const expectedDay = layers.rgb ? 'rgb' : layers.vis ? 'vis' : 'ir';
    const goesDark = layers.rgb || layers.vis;
    const expectedNight = !goesDark ? 'ir' : layers.ir ? 'ir' : 'geocolour';
    expect(blend(layers, 1.5).baseLayer).toBe(expectedDay);
    expect(blend(layers, 1.5).nightFallbackBase).toBe(null);
    expect(blend(layers, 1.49).baseLayer).toBe(expectedNight);
    expect(blend(layers, 1.49).isNightFallbackActive).toBe(goesDark);
    expect(blend(layers, 1.49).nightFallbackBase).toBe(goesDark ? expectedNight : null);
  });

  // GeoColour at night is a finished picture: nothing is laid over it, and only it is fetched.
  it.each(COMBINATIONS.filter(([, layers]) => !layers.ir))('%s at night shows GeoColour alone', (_name, layers) => {
    for (const solarElevation of [0, -30]) {
      const state = blend(layers, solarElevation);
      expect(state.isVisOverlayEnabled).toBe(false);
      expect(state.isIrOverlayEnabled).toBe(false);
      expect(state.isCloudOnlyIrMode).toBe(false);
      expect(getRenderedWmsLayers({ activeLayers: layers, blendState: state, fireHotspotEnabled: false }))
        .toEqual([LAYER_GEOCOLOUR]);
    }
  });

  // Recorded from the renderers as of December 2026, which both the live map and the export use.
  // A change here changes what people see: check it on the map at the same elevations.
  it('gives the same blend as before for every combination, from day to night', () => {
    const rows = COMBINATIONS.flatMap(([name, layers]) => [30, 5, 1.5, 1.49, -10].map((elevation) => {
      const state = blend(layers, elevation);
      const round = (value: number) => Number(value.toFixed(3));
      return [
        `${name} @ ${elevation}°`,
        `base=${state.baseLayer}`,
        `visOverlay=${state.isVisOverlayEnabled ? round(state.currentVisOverlayOpacity) : 'off'}`,
        `irOverlay=${state.isIrOverlayEnabled ? 'on' : 'off'}`,
        `cloudOnlyIr=${state.isCloudOnlyIrMode ? round(state.effectiveCloudOnlyIrOpacity) : 'off'}`,
        `floor=${round(state.cloudOnlyIrNightFloor)}`,
        `rgbBrightness=${round(state.rgbVisOnlyNightBrightness)}`,
      ].join(' ');
    }));
    expect(rows).toMatchInlineSnapshot(`
      [
        "RGB @ 30° base=rgb visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB @ 5° base=rgb visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB @ 1.5° base=rgb visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB @ 1.49° base=geocolour visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB @ -10° base=geocolour visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "VIS @ 30° base=vis visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "VIS @ 5° base=vis visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "VIS @ 1.5° base=vis visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "VIS @ 1.49° base=geocolour visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "VIS @ -10° base=geocolour visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "IR @ 30° base=ir visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "IR @ 5° base=ir visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "IR @ 1.5° base=ir visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "IR @ 1.49° base=ir visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "IR @ -10° base=ir visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB+VIS @ 30° base=rgb visOverlay=0.6 irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB+VIS @ 5° base=rgb visOverlay=0.6 irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB+VIS @ 1.5° base=rgb visOverlay=0.6 irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=0.813",
        "RGB+VIS @ 1.49° base=geocolour visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=0.812",
        "RGB+VIS @ -10° base=geocolour visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=0.55",
        "RGB+IR @ 30° base=rgb visOverlay=off irOverlay=on cloudOnlyIr=0.4 floor=0 rgbBrightness=1",
        "RGB+IR @ 5° base=rgb visOverlay=off irOverlay=on cloudOnlyIr=0.4 floor=0.222 rgbBrightness=1",
        "RGB+IR @ 1.5° base=rgb visOverlay=off irOverlay=on cloudOnlyIr=1 floor=1 rgbBrightness=1",
        "RGB+IR @ 1.49° base=ir visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB+IR @ -10° base=ir visOverlay=off irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "VIS+IR @ 30° base=vis visOverlay=off irOverlay=on cloudOnlyIr=0.4 floor=0 rgbBrightness=1",
        "VIS+IR @ 5° base=vis visOverlay=off irOverlay=on cloudOnlyIr=0.667 floor=0.667 rgbBrightness=1",
        "VIS+IR @ 1.5° base=vis visOverlay=off irOverlay=on cloudOnlyIr=1 floor=1 rgbBrightness=1",
        "VIS+IR @ 1.49° base=ir visOverlay=0.166 irOverlay=off cloudOnlyIr=off floor=1 rgbBrightness=1",
        "VIS+IR @ -10° base=ir visOverlay=0 irOverlay=off cloudOnlyIr=off floor=1 rgbBrightness=1",
        "RGB+VIS+IR @ 30° base=rgb visOverlay=0.6 irOverlay=on cloudOnlyIr=0.4 floor=0 rgbBrightness=1",
        "RGB+VIS+IR @ 5° base=rgb visOverlay=0.273 irOverlay=on cloudOnlyIr=0.4 floor=0.222 rgbBrightness=1",
        "RGB+VIS+IR @ 1.5° base=rgb visOverlay=0.148 irOverlay=on cloudOnlyIr=1 floor=1 rgbBrightness=1",
        "RGB+VIS+IR @ 1.49° base=ir visOverlay=0.148 irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
        "RGB+VIS+IR @ -10° base=ir visOverlay=0 irOverlay=off cloudOnlyIr=off floor=0 rgbBrightness=1",
      ]
    `);
  });
});

describe('HD enhancement', () => {
  it.each(COMBINATIONS)('applies in %s only when the view is exactly RGB+VIS', (name, layers) => {
    expect(isHdEnhancementActive(layers, true)).toBe(name === 'RGB+VIS');
    expect(isHdEnhancementActive(layers, false)).toBe(false);
  });

  it('previews nothing at zero strength', () => {
    expect(computeHdPreviewBoost({
      strength: 0, sharpen: 1, localContrast: 1, highlightProtection: 1, shadowProtection: 1, saturationAdjust: 30, preset: 'punchy',
    })).toEqual(NO_HD_PREVIEW);
  });
});

describe('computeLayerFilterValues', () => {
  const base = { visBrightness: 1, visContrast: 1, rgbVisOnlyNightBrightness: 1 };

  // The ceiling applies to both renderers, in every view: the export used to go up to 2.9.
  it.each([
    ['RGB alone', false, 2, RGB_SATURATION_CEILING],
    ['RGB alone below the ceiling', false, 1.6, 1.6],
    ['RGB+VIS, boosted past the ceiling', true, 2, RGB_SATURATION_CEILING],
    ['RGB+VIS, boosted below it', true, 1, 1.45],
  ])('caps the RGB saturation: %s', (_name, rgbVisFusion, rgbSaturation, expected) => {
    expect(computeLayerFilterValues({ ...base, rgbVisFusion, rgbSaturation }).rgbSaturation).toBeCloseTo(expected, 6);
  });

  it('keeps the HD preview inside the ceiling', () => {
    const values = computeLayerFilterValues({
      ...base,
      rgbVisFusion: true,
      rgbSaturation: 1.2,
      hdPreview: { saturation: 1.5, brightness: 1.1, visContrast: 1.3 },
    });
    expect(values.rgbSaturation).toBe(RGB_SATURATION_CEILING);
    expect(values.rgbBrightness).toBeCloseTo(1.12 * 1.1, 6);
    expect(values.visFusionContrast).toBeCloseTo(1.2 * 1.3, 6);
  });

  it('caps the VIS values blended over RGB', () => {
    const values = computeLayerFilterValues({ ...base, rgbVisFusion: true, rgbSaturation: 1, visBrightness: 1.8, visContrast: 2 });
    expect(values.visFusionBrightness).toBe(2);
    expect(values.visFusionContrast).toBe(2.4);
  });
});

describe('getDefaultExportKinds', () => {
  const layers = (rgb: boolean, vis: boolean, ir: boolean): ActiveLayers => ({ rgb, vis, ir });

  it('ticks every available kind by day', () => {
    expect(getDefaultExportKinds(layers(true, true, true), false)).toEqual(['vis', 'rgb', 'ir', 'hd', 'sandwich', 'hybrid']);
    expect(getDefaultExportKinds(layers(true, true, false), false)).toEqual(['vis', 'rgb', 'hd']);
  });

  it('ticks only the composite of the active layers at night', () => {
    const cases: [ActiveLayers, string[]][] = [
      [layers(true, false, false), ['rgb']],
      [layers(false, true, false), ['vis']],
      [layers(false, false, true), ['ir']],
      [layers(true, true, false), ['hd']],
      [layers(false, true, true), ['sandwich']],
      [layers(true, false, true), ['ir']],
      [layers(true, true, true), ['hybrid']],
    ];
    for (const [active, expected] of cases) {
      expect(getDefaultExportKinds(active, true), JSON.stringify(active)).toEqual(expected);
    }
  });
});

describe('base products', () => {
  it('reads anything unknown as the composite', () => {
    // GeoColour is no longer picked: old links and storage that name it get the composite.
    expect(sanitizeBaseProduct('geocolour')).toBe('composite');
    expect(sanitizeBaseProduct('composite')).toBe('composite');
    expect(sanitizeBaseProduct('fog')).toBe('fog');
    for (const value of [undefined, null, '', 'dust', 42, {}, ['geocolour']]) {
      expect(sanitizeBaseProduct(value), JSON.stringify(value)).toBe('composite');
    }
  });

  it('draws no RGB, VIS or IR under a standalone product', () => {
    const layers: ActiveLayers = { rgb: true, vis: true, ir: true };
    expect(getRenderedLayers(layers, 'composite')).toBe(layers);
    expect(getRenderedLayers(layers, 'geocolour')).toEqual(NO_LAYERS);
  });

  it('shows GeoColour alone where it stands in for fog, whatever layers were selected', () => {
    for (const solarElevation of [40, 0, -30]) {
      const state = computeLayerBlendState({
        activeLayers: { rgb: true, vis: true, ir: true },
        rgbHdOpacity: 0.5,
        sandwichOpacity: 0.4,
        autoReduceVisAtNight: true,
        solarElevation,
        baseProduct: 'geocolour',
      });
      expect(state.baseLayer, String(solarElevation)).toBe('geocolour');
      expect(state.isNightFallbackActive).toBe(false);
      expect(state.isVisOverlayEnabled).toBe(false);
      expect(state.isIrOverlayEnabled).toBe(false);
      expect(state.isCloudOnlyIrMode).toBe(false);
      expect(state.isRgbVisOnlyMode).toBe(false);
      expect(getRenderedWmsLayers({ activeLayers: NO_LAYERS, blendState: state, fireHotspotEnabled: false })).toEqual([LAYER_GEOCOLOUR]);
    }
  });

  it('exports fog as its own kind, and only that', () => {
    expect(getAvailableExportKindsFromLayers({ rgb: true, vis: true, ir: false }, 'fog')).toEqual(['fog']);
    expect(getDefaultExportKinds(NO_LAYERS, true, 'fog')).toEqual(['fog']);
    expect(getAvailableExportKindsFromLayers({ rgb: true, vis: true, ir: false })).toEqual(['vis', 'rgb', 'hd']);
  });
});

describe('fog', () => {
  const NIGHT = -20;

  // Checked on the server: no image from 10:00 to 13:50 UTC (10:00 answers with 09:50's), none
  // before 2025-06-06 18:40.
  it('has an image only at night, outside its daily gap and after its first one', () => {
    expect(getFogStandInReason('2026-12-20T09:50', NIGHT)).toBeNull();
    expect(getFogStandInReason('2026-12-20T10:00', NIGHT)).toBe('unpublished');
    expect(getFogStandInReason('2026-12-20T13:50', NIGHT)).toBe('unpublished');
    expect(getFogStandInReason('2026-12-20T14:00', NIGHT)).toBeNull();
    expect(getFogStandInReason('2026-12-20T14:00:00.000Z', NIGHT)).toBeNull();
    expect(getFogStandInReason('2025-06-06T18:30', NIGHT)).toBe('unpublished');
    expect(getFogStandInReason('2025-06-06T18:40', NIGHT)).toBeNull();
    // The night fallback's threshold, at the map centre.
    expect(getFogStandInReason('2026-12-20T21:00', NIGHT_ELEVATION)).toBe('day');
    expect(getFogStandInReason('2026-12-20T21:00', NIGHT_ELEVATION - 0.1)).toBeNull();
  });

  it('stays selected and draws GeoColour while it has no image', () => {
    expect(getDrawnBaseProduct('fog', '2026-12-20T21:00', NIGHT)).toBe('fog');
    expect(getDrawnBaseProduct('fog', '2026-12-20T12:00', NIGHT)).toBe('geocolour');
    expect(getDrawnBaseProduct('fog', '2026-12-20T21:00', 30)).toBe('geocolour');
    expect(getDrawnBaseProduct('composite', '2026-12-20T12:00', NIGHT)).toBe('composite');
  });

  // Probing fog alone held "Dernier" on 09:50 until about 14:30 wherever the centre was dark at
  // 09:50, while GeoColour had every slot in between.
  it('lets "Dernier" move on GeoColour while fog has no image', () => {
    const drawnAtNight = (time: string) => getDrawnBaseProduct('fog', time, NIGHT) === 'fog';
    // Others (GeoColour among them) at 10:20, in fog's gap: GeoColour shows there, it stands.
    expect(pickFogLatestTime('2026-12-20T10:20', '2026-12-20T09:50', drawnAtNight)).toBe('2026-12-20T10:20');
    // At night outside the gap, fog's own latest time caps it.
    expect(pickFogLatestTime('2026-12-20T03:20', '2026-12-20T03:10', drawnAtNight)).toBe('2026-12-20T03:10');
    expect(pickFogLatestTime('2026-12-20T03:10', '2026-12-20T03:20', drawnAtNight)).toBe('2026-12-20T03:10');
    // By day, fog is not drawn anywhere: the others' time stands.
    expect(pickFogLatestTime('2026-12-20T15:00', '2026-12-20T14:50', () => false)).toBe('2026-12-20T15:00');
  });

  it('is drawn alone and probed alone, and exported as its own kind', () => {
    const state = computeLayerBlendState({
      activeLayers: { rgb: true, vis: true, ir: false },
      rgbHdOpacity: 0.5,
      sandwichOpacity: 0.4,
      autoReduceVisAtNight: true,
      solarElevation: NIGHT,
      baseProduct: 'fog',
    });
    expect(state.baseLayer).toBe('fog');
    expect(state.nightFallbackBase).toBeNull();
    expect(getRenderedWmsLayers({ activeLayers: NO_LAYERS, blendState: state, fireHotspotEnabled: false })).toEqual([LAYER_FOG]);
    expect(getAvailableExportKindsFromLayers({ rgb: true, vis: true, ir: false }, 'fog')).toEqual(['fog']);
    expect(getExportKindProduct('fog')).toBe('fog');
  });
});

describe('overlays', () => {
  it('reads links and storage, dropping unknown ids and repeats', () => {
    expect(sanitizeOverlays(['lightning'])).toEqual(['lightning']);
    expect(sanitizeOverlays(['lightning', 'lightning', 'rain'])).toEqual(['lightning']);
    // Drawing order, whatever order the link lists them in: rain under lightning.
    expect(sanitizeOverlays(['lightning', 'precipitation'])).toEqual(['precipitation', 'lightning']);
    expect(sanitizeOverlays(undefined)).toEqual([]);
    expect(sanitizeOverlays('lightning')).toEqual([]);
  });

  // Read from links and storage: clamped (rule 5), and each overlay's default when missing.
  it('reads overlay opacities with their defaults and limits', () => {
    expect(sanitizeOverlayOpacity(undefined)).toEqual({ precipitation: 0.6, lightning: 1 });
    expect(sanitizeOverlayOpacity({ precipitation: 0.3 })).toEqual({ precipitation: 0.3, lightning: 1 });
    expect(sanitizeOverlayOpacity({ precipitation: 0, lightning: 4 })).toEqual({ precipitation: 0.1, lightning: 1 });
    expect(sanitizeOverlayOpacity({ precipitation: '0.3', lightning: Number.NaN })).toEqual({ precipitation: 0.6, lightning: 1 });
    expect(sanitizeOverlayOpacity([0.2])).toEqual({ precipitation: 0.6, lightning: 1 });
  });

  it('reads an overlay blend from a link or storage', () => {
    expect(sanitizeOverlayBlend(undefined)).toEqual({ precipitation: 'normal', lightning: 'normal' });
    expect(sanitizeOverlayBlend({ precipitation: 'multiply' })).toEqual({ precipitation: 'multiply', lightning: 'normal' });
    expect(sanitizeOverlayBlend({ precipitation: 'screen', lightning: 1 })).toEqual({ precipitation: 'normal', lightning: 'normal' });
    expect(sanitizeOverlayBlend(['multiply'])).toEqual({ precipitation: 'normal', lightning: 'normal' });
  });

  // Rule 5, and a threshold always starts a class, so the panel's slider can show it.
  it('reads the rain threshold from a link or storage', () => {
    expect(RAIN_MINIMUM_STEPS).toEqual([0, 2, 4, 7, 10, 15, 20, 25, 30, 40, 50]);
    expect(sanitizeRainMinimum(undefined)).toBe(2);
    expect(sanitizeRainMinimum('4')).toBe(2);
    expect(sanitizeRainMinimum(Number.NaN)).toBe(2);
    expect(sanitizeRainMinimum(0)).toBe(0);
    expect(sanitizeRainMinimum(7)).toBe(7);
    expect(sanitizeRainMinimum(8.5)).toBe(7);
    expect(sanitizeRainMinimum(1.9)).toBe(0);
    expect(sanitizeRainMinimum(-3)).toBe(0);
    expect(sanitizeRainMinimum(500)).toBe(50);
  });

  it('hides the rain classes below the threshold, and keeps EUMETSAT\'s colours for the rest', () => {
    const opacities = (sld: string) => [...sld.matchAll(/color="(#[0-9a-f]{6})" opacity="(\d)"/g)]
      .map(([, color, opacity]) => `${color}:${opacity}`);
    // The first entry is the transparent floor under 0.001 mm/h, then one per class.
    expect(opacities(buildRainSld(0))).toEqual(['#000000:0', ...RAIN_CLASSES.map((c) => `${c.color}:1`)]);
    expect(opacities(buildRainSld(4))).toEqual([
      '#000000:0', '#ccffcc:0', '#99e699:0', ...RAIN_CLASSES.slice(2).map((c) => `${c.color}:1`),
    ]);
    expect(buildRainSld(2)).toContain(`<Name>${LAYER_PRECIPITATION}</Name>`);
    expect(buildRainSld(2)).toContain('type="intervals"');
  });

  it('sends a style only for rain', () => {
    expect(getOverlayWmsParams('precipitation', 2)).toEqual({ sld_body: buildRainSld(2) });
    expect(getOverlayWmsParams('lightning', 2)).toEqual({});
  });

  // The time dimension snaps to the nearest image: before the first one, it would show that one.
  it('has no lightning before its first image', () => {
    expect(isOverlayAvailableAt('lightning', '2025-05-30T14:50')).toBe(false);
    expect(isOverlayAvailableAt('lightning', '2025-05-30T15:00')).toBe(true);
    expect(isOverlayAvailableAt('lightning', '2025-05-30T15:00:00.000Z')).toBe(true);
    expect(getDrawnOverlays(['lightning'], '2025-01-01T12:00')).toEqual([]);
    expect(getDrawnOverlays(['lightning'], '2026-12-19T12:00')).toEqual(['lightning']);
    // Rain starts later: between the two, only lightning has an image.
    expect(getDrawnOverlays(['precipitation', 'lightning'], '2026-07-22T23:50')).toEqual(['lightning']);
    expect(getDrawnOverlays(['precipitation', 'lightning'], '2026-07-23T00:00')).toEqual(['precipitation', 'lightning']);
  });

  it('checks the freshness of a drawn overlay, on any base', () => {
    const geocolour = computeLayerBlendState({
      activeLayers: DEFAULT_ACTIVE_LAYERS,
      rgbHdOpacity: 0.6,
      sandwichOpacity: 0.4,
      autoReduceVisAtNight: true,
      solarElevation: -30,
      baseProduct: 'geocolour',
    });
    expect(getRenderedWmsLayers({
      activeLayers: NO_LAYERS, blendState: geocolour, fireHotspotEnabled: false, overlays: ['lightning'],
    })).toEqual([LAYER_GEOCOLOUR, LAYER_LIGHTNING]);
    expect(getRenderedWmsLayers({
      activeLayers: NO_LAYERS, blendState: geocolour, fireHotspotEnabled: false, overlays: [],
    })).toEqual([LAYER_GEOCOLOUR]);
  });

  // Lightning is published every 5 minutes; the slider walks 10.
  it('floors a verified latest time to the 10-minute grid', () => {
    expect(floorToTenMinutes('2026-12-19T12:45')).toBe('2026-12-19T12:40');
    expect(floorToTenMinutes('2026-12-19T12:40')).toBe('2026-12-19T12:40');
  });
});

describe('city labels', () => {
  // Zoom 6: Clermont-Ferrand's dot sits 80 px left of Lyon's, the same height. The dots are far
  // enough apart, the name is not (UX-10 in the audit).
  it('sees a long name running into the next city', () => {
    const lyon = estimateCityLabelBox(80, 0, 'Lyon', 6);
    expect(labelBoxesOverlap(estimateCityLabelBox(0, 0, 'Clermont-Ferrand', 6), lyon)).toBe(true);
    expect(labelBoxesOverlap(estimateCityLabelBox(0, 0, 'Vichy', 6), lyon)).toBe(false);
  });

  it('lets labels on separate lines be', () => {
    const above = estimateCityLabelBox(0, 0, 'Clermont-Ferrand', 6);
    expect(labelBoxesOverlap(above, estimateCityLabelBox(20, 40, 'Lyon', 6))).toBe(false);
    expect(labelBoxesOverlap(above, estimateCityLabelBox(20, 20, 'Lyon', 6))).toBe(true);
  });
});

describe('geographic layers', () => {
  it('decodes a line dataset into one multi-line feature', () => {
    const decoded = decodeLineDataset({ scale: 10, lines: [[23, 485, 1, -2, 0, 3], [-10, 0, 5, 5]] });
    expect(decoded.features).toHaveLength(1);
    expect(decoded.features[0].geometry).toEqual({
      type: 'MultiLineString',
      coordinates: [[[2.3, 48.5], [2.4, 48.3], [2.4, 48.6]], [[-1, 0], [-0.5, 0.5]]],
    });
  });

  it('refuses anything that is not a line dataset', () => {
    expect(() => decodeLineDataset(null)).toThrow();
    expect(() => decodeLineDataset({ type: 'FeatureCollection', features: [] })).toThrow();
    expect(() => decodeLineDataset({ scale: 0, lines: [] })).toThrow();
    expect(() => decodeLineDataset({ scale: 10, lines: [[1, 2, 3]] })).toThrow();
  });

  it('credits the sources of the layers drawn in the watermark', () => {
    expect(getWatermarkText('Sources: EUMETSAT / MTG | MTG-RGB-HD', [])).toBe('Sources: EUMETSAT / MTG | MTG-RGB-HD');
    expect(getWatermarkText('Sources: EUMETSAT / MTG | MTG-RGB-HD', ['Natural Earth', 'IGN Admin Express 2026']))
      .toBe('Sources: EUMETSAT / MTG · Natural Earth · IGN Admin Express 2026 | MTG-RGB-HD');
    expect(getWatermarkText('Source: EUMETSAT / MTG | MTG-RGB-HD', ['Natural Earth']))
      .toBe('Sources: EUMETSAT / MTG · Natural Earth | MTG-RGB-HD');
  });

  // The files the app ships, as scripts/build-geo.ts wrote them.
  it.each([
    ['borders.json', { west: -81, east: 81, south: -81, north: 81 }],
    ['departments.json', { west: -62, east: 56, south: -22, north: 52 }],
  ])('ships %s decodable and where it belongs', (file, bounds) => {
    const decoded = decodeLineDataset(JSON.parse(readFileSync(`public/data/${file}`, 'utf8')));
    const lines = decoded.features[0].geometry.coordinates;
    expect(lines.length).toBeGreaterThan(100);
    const extent = lines.flat().reduce(
      (box, [lng, lat]) => ({
        west: Math.min(box.west, lng), east: Math.max(box.east, lng),
        south: Math.min(box.south, lat), north: Math.max(box.north, lat),
      }),
      { west: Infinity, east: -Infinity, south: Infinity, north: -Infinity },
    );
    expect(extent.west).toBeGreaterThanOrEqual(bounds.west);
    expect(extent.east).toBeLessThanOrEqual(bounds.east);
    expect(extent.south).toBeGreaterThanOrEqual(bounds.south);
    expect(extent.north).toBeLessThanOrEqual(bounds.north);
  });
});
