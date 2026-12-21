import React, { useEffect, useRef, useState } from 'react';
import type * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Loader2 } from 'lucide-react';

import {
  HD_PRESET_SLIDER_VALUES,
  MAX_PLAYBACK_FPS,
  MIN_PLAYBACK_FPS,
  PLAYBACK_QUALITY_CHOICES,
  type PlaybackQuality,
} from './animationSettings';
import type { ExportSource, RenderSettings } from './dualMapExport';
import {
  ARCHIVE_START,
  clampAdjustment,
  clampMapView,
  computeHdPreviewBoost,
  computeLayerBlendState,
  computeLayerFilterValues,
  DEFAULT_ACTIVE_LAYERS,
  DEFAULT_BASE_PRODUCT,
  getAnimationExportKind,
  getDrawnBaseProduct,
  getDrawnOverlays,
  getLatestAvailableTime,
  getRenderedLayers,
  getRenderedWmsLayers,
  IR_STYLES,
  isHdEnhancementActive,
  NO_HD_PREVIEW,
  readStoredJson,
  safeSetLocalStorage,
  sanitizeActiveLayers,
  sanitizeBaseProduct,
  sanitizeMapOptions,
  sanitizeOverlayBlend,
  sanitizeOverlayOpacity,
  sanitizeOverlays,
  sanitizeRainMinimum,
  sanitizeUtcMinuteValue,
  STORAGE_KEYS,
  themedClass,
  type ActiveLayers,
  type BaseProduct,
  type HdEnhancementPreset,
  type MapOptions,
  type MapViewState,
  type OverlayBlendSettings,
  type OverlayId,
  type OverlayOpacity,
} from './dualMapViewerShared';
import { getTranslator, type Language } from './i18n';
import { loadExport } from './loadExport';
import { AppHeader } from './panels/AppHeader';
import { ExportModal } from './panels/ExportModal';
import { HeaderOverflowMenu } from './panels/HeaderMenus';
import { HelpModal } from './panels/HelpModal';
import { InfoModal } from './panels/InfoModal';
import { ErrorToast, ImageryUnavailableBanner, Map2ControlBar, Map2TitleBadge, ZoomControl } from './panels/MapControls';
import { PlaybackExitModal } from './panels/PlaybackExitModal';
import { TimeDock } from './panels/TimeDock';
import { readShareSnapshotFromUrl, type ShareSnapshot, type ThemeMode } from './shareSnapshot';
import { DYNAMIC_TILE_STYLES } from './tileStyles';
import { useDualMapLeaflet } from './useDualMapLeaflet';
import { useExportModal } from './useExportModal';
import { useGlobalShortcuts } from './useGlobalShortcuts';
import { useImageAdjustments } from './useImageAdjustments';
import { useLatestImageTime } from './useLatestImageTime';
import { usePlayback } from './usePlayback';
import { usePlaybackSettings } from './usePlaybackSettings';
import { useShareLink } from './useShareLink';
import { useViewerPanelsState } from './useViewerPanelsState';

export default function DualMapViewer() {
  const [sharedSnapshot] = useState<Partial<ShareSnapshot> | null>(() => readShareSnapshotFromUrl());
  const rememberedMapView = readStoredJson<MapViewState | null>(STORAGE_KEYS.lastMapView, null);
  const initialMapView = clampMapView(sharedSnapshot?.mapView ?? rememberedMapView);
  const [mapViewState, setMapViewState] = useState<MapViewState | null>(initialMapView);
  const [justCopiedShareLink, setJustCopiedShareLink] = useState(false);
  const [activeLayers, setActiveLayers] = useState<ActiveLayers>(() => {
    const fromShare = sharedSnapshot?.activeLayers;
    if (fromShare) return sanitizeActiveLayers(fromShare);
    const stored = readStoredJson<unknown>(STORAGE_KEYS.activeLayers, DEFAULT_ACTIVE_LAYERS);
    return sanitizeActiveLayers(stored);
  });
  // The RGB/VIS/IR selection above is kept while another product is shown; `renderedLayers` is
  // what the map, the export and the controls work from.
  // A link made before products existed shows the composite, whatever this browser remembers.
  const [baseProduct, setBaseProduct] = useState<BaseProduct>(() => (
    sharedSnapshot
      ? sanitizeBaseProduct(sharedSnapshot.baseProduct)
      : sanitizeBaseProduct(readStoredJson<unknown>(STORAGE_KEYS.baseProduct, DEFAULT_BASE_PRODUCT))
  ));
  const renderedLayers = getRenderedLayers(activeLayers, baseProduct);
  // Like the product, a link decides alone: one made before overlays existed means none.
  const [overlays, setOverlays] = useState<OverlayId[]>(() => (
    sharedSnapshot
      ? sanitizeOverlays(sharedSnapshot.overlays)
      : sanitizeOverlays(readStoredJson<unknown>(STORAGE_KEYS.overlays, []))
  ));
  // A link without opacities (made before they existed) shows each overlay at its default.
  const [overlayOpacity, setOverlayOpacity] = useState<OverlayOpacity>(() => (
    sharedSnapshot
      ? sanitizeOverlayOpacity(sharedSnapshot.overlayOpacity)
      : sanitizeOverlayOpacity(readStoredJson<unknown>(STORAGE_KEYS.overlayOpacity, {}))
  ));
  const [overlayBlend, setOverlayBlend] = useState<OverlayBlendSettings>(() => (
    sharedSnapshot
      ? sanitizeOverlayBlend(sharedSnapshot.overlayBlend)
      : sanitizeOverlayBlend(readStoredJson<unknown>(STORAGE_KEYS.overlayBlend, {}))
  ));
  // A link made before the threshold existed showed every class: it still does. Storage without
  // it gets the default, which hides the palest class.
  const [rainMinimum, setRainMinimum] = useState<number>(() => (
    sharedSnapshot
      ? sanitizeRainMinimum(sharedSnapshot.rainMinimum ?? 0)
      : sanitizeRainMinimum(readStoredJson<unknown>(STORAGE_KEYS.rainMinimum, undefined))
  ));
  const [fireHotspotEnabled, setFireHotspotEnabled] = useState<boolean>(() => {
    if (typeof sharedSnapshot?.fireHotspotEnabled === 'boolean') return sharedSnapshot.fireHotspotEnabled;
    return readStoredJson<boolean>(STORAGE_KEYS.fireHotspotEnabled, false);
  });
  // Language and theme belong to whoever reads: a link uses its own only for a visitor who never
  // chose one, and does not save them (UX-08). Saved when picked, and on any visit without a link,
  // so a visitor who kept the default still has it stored when a link in another language comes.
  const [language, setLanguage] = useState<Language>(() => {
    const stored = readStoredJson<unknown>(STORAGE_KEYS.language, null);
    if (stored === 'fr' || stored === 'en') return stored;
    if (sharedSnapshot?.language === 'fr' || sharedSnapshot?.language === 'en') return sharedSnapshot.language;
    return 'fr';
  });
  // One-letter shortcuts can be turned off (WCAG 2.1.4): a voice command or a stray key would
  // otherwise trigger them. The reader's own choice, like the language: never from a link.
  const [shortcutsEnabled, setShortcutsEnabled] = useState<boolean>(() => (
    readStoredJson<unknown>(STORAGE_KEYS.shortcutsEnabled, true) !== false
  ));
  const chooseShortcutsEnabled = (next: boolean) => {
    setShortcutsEnabled(next);
    safeSetLocalStorage(STORAGE_KEYS.shortcutsEnabled, JSON.stringify(next));
  };
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const stored = readStoredJson<unknown>(STORAGE_KEYS.themeMode, null);
    if (stored === 'dark' || stored === 'light' || stored === 'auto') return stored;
    if (sharedSnapshot?.themeMode === 'dark' || sharedSnapshot?.themeMode === 'light' || sharedSnapshot?.themeMode === 'auto') {
      return sharedSnapshot.themeMode;
    }
    return 'auto';
  });
  const chooseLanguage = (next: Language) => {
    setLanguage(next);
    safeSetLocalStorage(STORAGE_KEYS.language, JSON.stringify(next));
  };
  const chooseThemeMode = (next: ThemeMode) => {
    setThemeMode(next);
    safeSetLocalStorage(STORAGE_KEYS.themeMode, JSON.stringify(next));
  };
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  });
  const t = getTranslator(language);

  const {
    adjustmentsRef,
    exportModalRef,
    overlaysRef,
    helpRef,
    infoRef,
    isAdjustmentsOpen,
    isExportModalOpen,
    isOverlaysOpen,
    isHelpOpen,
    isInfoOpen,
    isOverflowMenuOpen,
    overflowMenuRef,
    setIsAdjustmentsOpen,
    setIsExportModalOpen,
    setIsOverlaysOpen,
    setIsHelpOpen,
    setIsInfoOpen,
    setIsOverflowMenuOpen,
  } = useViewerPanelsState();

  const { shareToastMessage, setShareToastMessage, copyShareLink } = useShareLink();
  // Errors stay on screen until dismissed (ErrorToast); a new attempt clears the last one.
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    autoReduceVisAtNight,
    fireHotspotMinBrightness,
    fireHotspotMinRedBlueDiff,
    fireHotspotOpacity,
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
    irStyle,
    resetHdEnhancement,
    resetAdjustments: resetImageAdjustments,
    rgbHdOpacity,
    rgbSaturation,
    sandwichOpacity,
    setAutoReduceVisAtNight,
    setHdEnhanceEnabled,
    setHdEnhanceHighlightProtection,
    setHdEnhanceLocalContrast,
    setHdEnhanceNoiseReduction,
    setHdEnhancePreset,
    setHdEnhanceRadius,
    setHdEnhanceSaturationAdjust,
    setHdEnhanceShadowProtection,
    setHdEnhanceSharpen,
    setHdEnhanceStrength,
    setFireHotspotMinBrightness,
    setFireHotspotMinRedBlueDiff,
    setFireHotspotOpacity,
    setIrStyle,
    setRgbHdOpacity,
    setRgbSaturation,
    setSandwichOpacity,
    setVisBrightness,
    setVisContrast,
    visBrightness,
    visContrast,
  } = useImageAdjustments();
  // The fire opacity is one of the image adjustments; the overlay opacities next to it in the
  // overlays panel go back to their defaults with it.
  const resetAdjustments = () => {
    resetImageAdjustments();
    setOverlayOpacity(sanitizeOverlayOpacity(undefined));
    setOverlayBlend(sanitizeOverlayBlend(undefined));
    setRainMinimum(sanitizeRainMinimum(undefined));
  };

  // Once a shared view has been read into `sharedSnapshot` (above), strip the `view` query param
  // from the address bar so it stops being the source of truth: without this, `initialMapView`
  // (derived from `sharedSnapshot?.mapView` on every render) keeps winning over the user's actual
  // panned position for reads that happen to re-run off this URL (e.g. a page refresh), which is
  // what made the map appear to keep "snapping back" to the originally-shared spot instead of
  // just applying it once. Runs once on mount, after the value has already been captured into
  // state — removing the param doesn't affect the already-loaded `sharedSnapshot`.
  useEffect(() => {
    if (!sharedSnapshot || typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    if (!params.has('view')) return;
    params.delete('view');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }, [sharedSnapshot]);

  useEffect(() => {
    if (!sharedSnapshot) return;

    if (typeof sharedSnapshot.visBrightness === 'number') {
      setVisBrightness(clampAdjustment('visBrightness', sharedSnapshot.visBrightness));
    }
    if (typeof sharedSnapshot.visContrast === 'number') {
      setVisContrast(clampAdjustment('visContrast', sharedSnapshot.visContrast));
    }
    if (typeof sharedSnapshot.rgbSaturation === 'number') {
      setRgbSaturation(clampAdjustment('rgbSaturation', sharedSnapshot.rgbSaturation));
    }
    if (typeof sharedSnapshot.rgbHdOpacity === 'number') {
      setRgbHdOpacity(clampAdjustment('rgbHdOpacity', sharedSnapshot.rgbHdOpacity));
    }
    if (typeof sharedSnapshot.sandwichOpacity === 'number') {
      setSandwichOpacity(clampAdjustment('sandwichOpacity', sharedSnapshot.sandwichOpacity));
    }
    if (typeof sharedSnapshot.fireHotspotOpacity === 'number') {
      setFireHotspotOpacity(clampAdjustment('fireHotspotOpacity', sharedSnapshot.fireHotspotOpacity));
    }
    if (typeof sharedSnapshot.fireHotspotMinRedBlueDiff === 'number') {
      setFireHotspotMinRedBlueDiff(clampAdjustment('fireHotspotMinRedBlueDiff', sharedSnapshot.fireHotspotMinRedBlueDiff));
    }
    if (typeof sharedSnapshot.fireHotspotMinBrightness === 'number') {
      setFireHotspotMinBrightness(clampAdjustment('fireHotspotMinBrightness', sharedSnapshot.fireHotspotMinBrightness));
    }
    if (typeof sharedSnapshot.autoReduceVisAtNight === 'boolean') {
      setAutoReduceVisAtNight(sharedSnapshot.autoReduceVisAtNight);
    }
    if (typeof sharedSnapshot.hdEnhanceEnabled === 'boolean') {
      setHdEnhanceEnabled(sharedSnapshot.hdEnhanceEnabled);
    }
    if (typeof sharedSnapshot.hdEnhanceStrength === 'number') {
      setHdEnhanceStrength(clampAdjustment('hdEnhanceStrength', sharedSnapshot.hdEnhanceStrength));
    }
    if (typeof sharedSnapshot.hdEnhanceSharpen === 'number') {
      setHdEnhanceSharpen(clampAdjustment('hdEnhanceSharpen', sharedSnapshot.hdEnhanceSharpen));
    }
    if (typeof sharedSnapshot.hdEnhanceRadius === 'number') {
      setHdEnhanceRadius(clampAdjustment('hdEnhanceRadius', sharedSnapshot.hdEnhanceRadius));
    }
    if (typeof sharedSnapshot.hdEnhanceLocalContrast === 'number') {
      setHdEnhanceLocalContrast(clampAdjustment('hdEnhanceLocalContrast', sharedSnapshot.hdEnhanceLocalContrast));
    }
    if (typeof sharedSnapshot.hdEnhanceHighlightProtection === 'number') {
      setHdEnhanceHighlightProtection(clampAdjustment('hdEnhanceHighlightProtection', sharedSnapshot.hdEnhanceHighlightProtection));
    }
    if (typeof sharedSnapshot.hdEnhanceSaturationAdjust === 'number') {
      setHdEnhanceSaturationAdjust(clampAdjustment('hdEnhanceSaturationAdjust', sharedSnapshot.hdEnhanceSaturationAdjust));
    }
    if (typeof sharedSnapshot.hdEnhanceNoiseReduction === 'number') {
      setHdEnhanceNoiseReduction(clampAdjustment('hdEnhanceNoiseReduction', sharedSnapshot.hdEnhanceNoiseReduction));
    }
    if (typeof sharedSnapshot.hdEnhanceShadowProtection === 'number') {
      setHdEnhanceShadowProtection(clampAdjustment('hdEnhanceShadowProtection', sharedSnapshot.hdEnhanceShadowProtection));
    }
    if (
      sharedSnapshot.hdEnhancePreset === 'natural'
      || sharedSnapshot.hdEnhancePreset === 'balanced'
      || sharedSnapshot.hdEnhancePreset === 'punchy'
      || sharedSnapshot.hdEnhancePreset === 'analyze'
      || sharedSnapshot.hdEnhancePreset === 'custom'
    ) {
      setHdEnhancePreset(sharedSnapshot.hdEnhancePreset);
    }
    const matchedIrStyle = IR_STYLES.find((style) => style.id === sharedSnapshot.irStyle);
    if (matchedIrStyle) {
      setIrStyle(matchedIrStyle.id);
    }
  }, [
    setAutoReduceVisAtNight,
    setFireHotspotMinBrightness,
    setFireHotspotMinRedBlueDiff,
    setFireHotspotOpacity,
    setHdEnhanceEnabled,
    setHdEnhanceHighlightProtection,
    setHdEnhanceLocalContrast,
    setHdEnhanceNoiseReduction,
    setHdEnhancePreset,
    setHdEnhanceRadius,
    setHdEnhanceSaturationAdjust,
    setHdEnhanceShadowProtection,
    setHdEnhanceSharpen,
    setHdEnhanceStrength,
    setIrStyle,
    setRgbHdOpacity,
    setRgbSaturation,
    setSandwichOpacity,
    setVisBrightness,
    setVisContrast,
    sharedSnapshot,
  ]);

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.activeLayers, JSON.stringify(activeLayers));
  }, [activeLayers]);

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.baseProduct, JSON.stringify(baseProduct));
  }, [baseProduct]);

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.overlays, JSON.stringify(overlays));
  }, [overlays]);

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.overlayOpacity, JSON.stringify(overlayOpacity));
  }, [overlayOpacity]);

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.overlayBlend, JSON.stringify(overlayBlend));
  }, [overlayBlend]);

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.rainMinimum, JSON.stringify(rainMinimum));
  }, [rainMinimum]);

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.fireHotspotEnabled, JSON.stringify(fireHotspotEnabled));
  }, [fireHotspotEnabled]);

  useEffect(() => {
    if (!sharedSnapshot) safeSetLocalStorage(STORAGE_KEYS.language, JSON.stringify(language));
    // Screen readers pick their pronunciation from this, and browsers their translate prompt.
    document.documentElement.lang = language;
    // `sharedSnapshot` is read once on mount and never changes.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  useEffect(() => {
    if (!sharedSnapshot) safeSetLocalStorage(STORAGE_KEYS.themeMode, JSON.stringify(themeMode));
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [themeMode]);

  useEffect(() => {
    if (themeMode === 'dark' || themeMode === 'light') {
      // Deliberate: an explicit theme mirrors into the resolved one, like the system listener below.
      // oxlint-disable-next-line react/set-state-in-effect
      setResolvedTheme(themeMode);
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: light)');
    const syncFromSystem = () => setResolvedTheme(mediaQuery.matches ? 'light' : 'dark');
    syncFromSystem();

    mediaQuery.addEventListener('change', syncFromSystem);
    return () => mediaQuery.removeEventListener('change', syncFromSystem);
  }, [themeMode]);

  const [mapOptions, setMapOptions] = useState<MapOptions>(() => {
    const defaults: MapOptions = {
      bordersOpacity: 0.4,
      cityDensity: 1,
      franceDepartmentsOpacity: 0.9,
      showBorders: false,
      showCities: false,
      showFranceDepartments: false,
    };
    const stored = sanitizeMapOptions(readStoredJson<unknown>(STORAGE_KEYS.mapOptions, defaults), defaults);
    return sanitizeMapOptions({ ...stored, ...sharedSnapshot?.mapOptions }, stored);
  });

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.mapOptions, JSON.stringify(mapOptions));
  }, [mapOptions]);

  useEffect(() => {
    if (!mapViewState) return;
    safeSetLocalStorage(STORAGE_KEYS.lastMapView, JSON.stringify(mapViewState));
  }, [mapViewState]);

  // Initialize time to current time (rounded to nearest 10 mins as MTG is every 10 min, with buffer).
  // Priority: share-link snapshot > last time the user viewed (persisted below) > "latest available".
  // Both sources are validated rather than trusted: an unusable value is treated as absent, so a
  // malformed share link or a corrupted storage entry degrades to "start at latest" instead of
  // throwing on `currentTime.split('T')` and blanking the app (see sanitizeUtcMinuteValue).
  const sharedCurrentTime = sanitizeUtcMinuteValue(sharedSnapshot?.currentTime);
  const restoredCurrentTime = sharedCurrentTime
    ?? sanitizeUtcMinuteValue(readStoredJson<unknown>(STORAGE_KEYS.currentTime, null));
  const hadRestoredCurrentTimeRef = useRef(restoredCurrentTime !== null);
  const [currentTime, setCurrentTime] = useState(() => restoredCurrentTime ?? getLatestAvailableTime());

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.currentTime, JSON.stringify(currentTime));
  }, [currentTime]);

  // Before an overlay's first image, nothing is drawn or fetched for it (see `OverlayDefinition`).
  // What the freshness probe checks; the map decides from the time it shows (useDualMapLeaflet).
  const drawnOverlays = getDrawnOverlays(overlays, currentTime);

  const {
    cityLoadPromiseRef,
    fogStandInReason,
    effectiveHybridVisOpacity,
    effectiveSandwichOpacity,
    getVisibleCities,
    nightFallbackBase,
    isRgbVisOnlyMode,
    rgbVisOnlyNightBrightness,
    isImageryUnavailable,
    isMapLoading,
    loadingProgress,
    loadingTileCount,
    bordersDataRef,
    departmentsDataRef,
    map2Instance,
    map2Ref,
    retryImagery,
    solarElevation,
  } = useDualMapLeaflet({
    autoReduceVisAtNight,
    activeLayers: renderedLayers,
    baseProduct,
    overlays,
    overlayOpacity,
    overlayBlend,
    rainMinimum,
    currentTime,
    fireHotspotEnabled,
    fireHotspotMinBrightness,
    fireHotspotMinRedBlueDiff,
    fireHotspotOpacity,
    initialMapView,
    irStyle,
    mapOptions,
    onMapViewChange: setMapViewState,
    rgbHdOpacity,
    sandwichOpacity,
  });

  // Which WMS layers are actually on screen right now — NOT simply `activeLayers` (issue #55).
  // At dusk `isNightFallbackActive` renders a stand-in as the base (GeoColour in RGB+VIS mode, raw
  // IR in VIS+IR mode), a layer `activeLayers` does not name; probing only the flagged-active layers left the visible base
  // layer's freshness unchecked, so it silently snapped to a different instant than the overlays.
  // Derived from `computeLayerBlendState`, the same function the renderers use to decide what to
  // draw, so the probe set cannot drift away from what is actually drawn.
  const renderedWmsLayers = getRenderedWmsLayers({
    activeLayers: renderedLayers,
    blendState: computeLayerBlendState({
      activeLayers: renderedLayers,
      rgbHdOpacity,
      sandwichOpacity,
      autoReduceVisAtNight,
      solarElevation,
      // Fog without an image at this time is not fetched: GeoColour is, and is probed instead.
      baseProduct: getDrawnBaseProduct(baseProduct, currentTime, solarElevation),
    }),
    fireHotspotEnabled,
    overlays: drawnOverlays,
  });
  const renderedWmsLayersKey = [...renderedWmsLayers].sort().join(',');

  const {
    autoUpdateEnabled,
    isAtLatest,
    isBackgroundRefresh,
    isJumpingToLatest,
    jumpToLatest,
    latestAvailableDatePart,
    latestAvailableTime,
    setAutoUpdateEnabled,
    setIsBackgroundRefresh,
  } = useLatestImageTime({
    baseProduct,
    currentTime,
    hadRestoredCurrentTimeRef,
    isMapLoading,
    map2Instance,
    renderedWmsLayers,
    setCurrentTime,
    sharedCurrentTime,
  });

  const applyHdSliderChange = (apply: () => void) => {
    apply();
    if (hdEnhancePreset !== 'custom') {
      setHdEnhancePreset('custom');
    }
  };

  const handleHdPresetChange = (preset: HdEnhancementPreset) => {
    setHdEnhancePreset(preset);
    if (preset === 'custom') return;

    const values = HD_PRESET_SLIDER_VALUES[preset];
    setHdEnhanceStrength(values.strength);
    setHdEnhanceSharpen(values.sharpen);
    setHdEnhanceRadius(values.radius);
    setHdEnhanceLocalContrast(values.localContrast);
    setHdEnhanceHighlightProtection(values.highlightProtection);
    setHdEnhanceSaturationAdjust(values.saturationAdjust);
    setHdEnhanceNoiseReduction(values.noiseReduction);
    setHdEnhanceShadowProtection(values.shadowProtection);
  };
  // HD enhancement acts on RGB+VIS only, here as in the export; elsewhere its setting is kept but
  // has no effect (FCT-07 in the audit).
  const isHdActive = isHdEnhancementActive(renderedLayers, hdEnhanceEnabled);
  const {
    rgbSaturation: rgbLayerEffectiveSaturationWithHd,
    rgbBrightness: rgbLayerEffectiveBrightness,
    visFusionBrightness: visHdLegacyBrightness,
    visFusionContrast: visHdLegacyContrast,
  } = computeLayerFilterValues({
    rgbVisFusion: isRgbVisOnlyMode,
    rgbSaturation,
    visBrightness,
    visContrast,
    rgbVisOnlyNightBrightness,
    hdPreview: isHdActive
      ? computeHdPreviewBoost({
        strength: hdEnhanceStrength,
        sharpen: hdEnhanceSharpen,
        localContrast: hdEnhanceLocalContrast,
        highlightProtection: hdEnhanceHighlightProtection,
        shadowProtection: hdEnhanceShadowProtection,
        saturationAdjust: hdEnhanceSaturationAdjust,
        preset: hdEnhancePreset,
      })
      : NO_HD_PREVIEW,
  });
  // The one kind an animation is rendered as: the composite of whatever layers are on.
  const animationKind = getAnimationExportKind(renderedLayers, baseProduct);

  // Fetched ahead once the map has drawn, so the first export does not wait for it, and a tab left
  // open across a deployment does not ask later for a file the site no longer has. A failure here
  // is silent: the export asks again when it is needed, and reports it then.
  useEffect(() => {
    if (!isMapLoading) loadExport().catch(() => {});
  }, [isMapLoading]);

  /** What the map shows, in the terms of the export: the one list every export is built from. */
  const renderSettings: RenderSettings = {
    activeLayers: renderedLayers,
    overlays,
    overlayOpacity,
    overlayBlend,
    rainMinimum,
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
  };

  // The data refs are read when an export starts, not when the map renders.
  const buildRenderOptions = (map: L.Map, mapContainer: HTMLDivElement): ExportSource => ({
    ...renderSettings,
    map,
    mapContainer,
    bordersData: bordersDataRef.current,
    departmentsData: departmentsDataRef.current,
    cityLoadPromise: cityLoadPromiseRef.current,
    getVisibleCities,
  });

  const playbackSettings = usePlaybackSettings({
    currentTime,
    latestAvailableDatePart,
    latestAvailableTime,
    sharedSnapshot,
  });
  const {
    gifColorCount,
    gifDitherLevel,
    gifFinalPauseMs,
    gifPaletteMode,
    playbackBoomerang,
    playbackFps,
    playbackPreset,
    playbackQuality,
    playbackRange,
    webmQuality,
  } = playbackSettings;

  const {
    closePlayback,
    downloadPlaybackAnimation,
    hasPlaybackOverlay,
    isAnimationPanelOpen,
    isPlaybackStale,
    isPlaying,
    isPreparingPlayback,
    leavePlaybackAfterMove,
    playbackDownloadFormat,
    playbackDownloadProgress,
    playbackExitPrompt,
    playbackFramePreview,
    playbackFrames,
    playbackIndex,
    playbackPreload,
    playbackSkippedCount,
    playbackUrls,
    relaunchPlayback,
    requestPlaybackExit,
    resumePlaybackAfterMove,
    seekPlayback,
    setIsAnimationPanelOpen,
    togglePlayback,
  } = usePlayback({
    animationKind,
    autoUpdateEnabled,
    baseProduct,
    buildRenderOptions,
    currentTime,
    isHdActive,
    latestAvailableTime,
    map2Instance,
    map2Ref,
    renderedWmsLayersKey,
    renderSettings,
    setAutoUpdateEnabled,
    setCurrentTime,
    setErrorMessage,
    setIsAdjustmentsOpen,
    setIsOverlaysOpen,
    settings: playbackSettings,
    t,
  });

  const applyTimeChange = (newTimeStr: string) => {
    setIsBackgroundRefresh(false);
    const newTime = new Date(newTimeStr);
    const maxTime = new Date(latestAvailableTime);

    if (newTime > maxTime) {
      setCurrentTime(latestAvailableTime);
    } else if (newTimeStr < ARCHIVE_START) {
      setCurrentTime(ARCHIVE_START);
    } else {
      setCurrentTime(newTimeStr);
    }
  };

  // The held-back action is the change itself, not this function: it runs once the user has chosen
  // to leave, from a render where the animation is still on, and would ask the question again.
  const handleTimeChange = (newTimeStr: string) => {
    if (requestPlaybackExit(() => applyTimeChange(newTimeStr))) return;
    applyTimeChange(newTimeStr);
  };

  const buildBaseExportOptions = () => {
    if (!map2Instance.current || !map2Ref.current) return null;
    return { ...buildRenderOptions(map2Instance.current, map2Ref.current), currentTime };
  };

  const {
    availableExportKinds,
    closeExportModal,
    downloadPack,
    downloadProgress,
    exportFormat,
    exportResolution,
    isExporting,
    isPreviewLoading,
    openExportModal,
    previewImages,
    selectedExportKinds,
    selectedExports,
    setExportFormat,
    setExportResolution,
    setSelectedExports,
  } = useExportModal({
    baseProduct,
    buildBaseExportOptions,
    isExportModalOpen,
    isNightFallbackActive: nightFallbackBase !== null,
    renderedLayers,
    setErrorMessage,
    setIsExportModalOpen,
    t,
  });

  const shareCurrentView = async () => {
    if (typeof window === 'undefined') return false;

    const map = map2Instance.current;
    const liveCenter = map?.getCenter();
    const liveZoom = map?.getZoom();
    const shareMapView = clampMapView(
      liveCenter && typeof liveZoom === 'number'
        ? { lat: liveCenter.lat, lng: liveCenter.lng, zoom: liveZoom }
        : mapViewState,
    );

    if (!shareMapView) {
      setShareToastMessage(t('shareUnavailable'));
      return false;
    }

    const snapshot: ShareSnapshot = {
      activeLayers,
      baseProduct,
      overlays,
      overlayOpacity,
      overlayBlend,
      rainMinimum,
      autoReduceVisAtNight,
      currentTime,
      fireHotspotEnabled,
      fireHotspotMinBrightness,
      fireHotspotMinRedBlueDiff,
      fireHotspotOpacity,
      gifColorCount,
      gifDitherLevel,
      gifFinalPauseMs,
      gifPaletteMode,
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
      irStyle,
      language,
      mapOptions,
      mapView: shareMapView,
      playbackBoomerang,
      playbackCustomDate: playbackRange.date,
      playbackCustomEndStep: playbackRange.endStep,
      playbackCustomStartStep: playbackRange.startStep,
      playbackFps,
      playbackPreset,
      playbackQuality,
      rgbHdOpacity,
      rgbSaturation,
      sandwichOpacity,
      themeMode,
      visBrightness,
      visContrast,
      webmQuality,
    };

    return copyShareLink(snapshot, { copied: t('shareCopied'), failed: t('shareCopyFailed') });
  };

  const shareCurrentViewWithFeedback = async () => {
    const copied = await shareCurrentView();
    if (copied) {
      setJustCopiedShareLink(true);
      window.setTimeout(() => setJustCopiedShareLink(false), 1600);
    }
  };

  // The map controls are inert while an animation is on screen (Map2ControlBar), so their keyboard
  // equivalents must be too. `F` was the dangerous one: toggling hotspots changes the layer set,
  // which closed the animation and dropped its cache with no confirmation at all. `R` rewrote the
  // image settings under frames rendered with the old ones, and `S` opened a panel nobody could see.
  const isMapLocked = hasPlaybackOverlay || isPreparingPlayback;
  const notifyMapLocked = () => setShareToastMessage(t('playbackSettingsLocked'));

  useGlobalShortcuts({
    isMapLocked,
    jumpToLatest,
    notifyMapLocked,
    openExportModal,
    requestPlaybackExit,
    resetAdjustments,
    setFireHotspotEnabled,
    setIsAdjustmentsOpen,
    setIsAnimationPanelOpen,
    setIsHelpOpen,
    setIsInfoOpen,
    shareCurrentViewWithFeedback,
    shortcutsEnabled,
  });

  const dynamicTileStyleVars = {
    '--mtg-vis-brightness': visBrightness,
    '--mtg-vis-contrast': visContrast,
    '--mtg-rgb-saturation': rgbLayerEffectiveSaturationWithHd,
    '--mtg-rgb-brightness': rgbLayerEffectiveBrightness,
    '--mtg-vis-hd-legacy-brightness': visHdLegacyBrightness,
    '--mtg-vis-hd-legacy-contrast': visHdLegacyContrast,
  } as React.CSSProperties;

  return (
    <div
      className={`theme-${resolvedTheme} flex flex-col h-dvh w-full font-sans overflow-hidden ${
        themedClass(resolvedTheme === 'light', 'bg-slate-100 text-slate-900', 'bg-[#0a0a0a] text-white')
      }`}
      style={dynamicTileStyleVars}
    >
      <AppHeader
        downloadProgress={downloadProgress}
        isExporting={isExporting}
        justCopiedShareLink={justCopiedShareLink}
        language={language}
        onExport={openExportModal}
        onHelpClick={() => setIsHelpOpen(true)}
        onInfoClick={() => setIsInfoOpen(true)}
        onLanguageChange={chooseLanguage}
        onOverflowMenuOpen={() => setIsOverflowMenuOpen(true)}
        onShare={() => { void shareCurrentViewWithFeedback(); }}
        onThemeModeChange={chooseThemeMode}
        t={t}
        theme={resolvedTheme}
        themeMode={themeMode}
      />

      {/* Map */}
      <main className="flex-1 w-full min-h-0 relative z-0">
        <div className="w-full h-full relative z-0">
          <div className="absolute top-4 left-4 right-4 z-[400] flex flex-col gap-2 pointer-events-none">
          <div className="flex flex-wrap items-start gap-2">
          <Map2TitleBadge activeLayers={renderedLayers} baseProduct={baseProduct} nightFallbackBase={nightFallbackBase} fogStandInReason={fogStandInReason} t={t} theme={resolvedTheme} />

          <Map2ControlBar
            isLocked={isMapLocked}
            isGeocolourNight={nightFallbackBase === 'geocolour'}
            activeLayers={activeLayers}
            baseProduct={baseProduct}
            renderedLayers={renderedLayers}
            adjustmentsRef={adjustmentsRef}
            autoReduceVisAtNight={autoReduceVisAtNight}
            effectiveHybridVisOpacity={effectiveHybridVisOpacity}
            effectiveSandwichOpacity={effectiveSandwichOpacity}
            fireHotspotEnabled={fireHotspotEnabled}
            fireHotspotMinBrightness={fireHotspotMinBrightness}
            fireHotspotMinRedBlueDiff={fireHotspotMinRedBlueDiff}
            fireHotspotOpacity={fireHotspotOpacity}
            overlaysRef={overlaysRef}
            hdEnhanceEnabled={hdEnhanceEnabled}
            hdEnhanceHighlightProtection={hdEnhanceHighlightProtection}
            hdEnhanceLocalContrast={hdEnhanceLocalContrast}
            hdEnhanceNoiseReduction={hdEnhanceNoiseReduction}
            hdEnhancePreset={hdEnhancePreset}
            hdEnhanceRadius={hdEnhanceRadius}
            hdEnhanceSaturationAdjust={hdEnhanceSaturationAdjust}
            hdEnhanceShadowProtection={hdEnhanceShadowProtection}
            hdEnhanceSharpen={hdEnhanceSharpen}
            hdEnhanceStrength={hdEnhanceStrength}
            irStyle={irStyle}
            isAdjustmentsOpen={isAdjustmentsOpen}
            isOverlaysOpen={isOverlaysOpen}
            mapOptions={mapOptions}
            onActiveLayersChange={(next) => setActiveLayers(sanitizeActiveLayers(next))}
            onBaseProductChange={setBaseProduct}
            currentTime={currentTime}
            overlays={overlays}
            onOverlaysChange={setOverlays}
            overlayOpacity={overlayOpacity}
            onOverlayOpacityChange={(id, value) => setOverlayOpacity((prev) => ({ ...prev, [id]: clampAdjustment('overlayOpacity', value) }))}
            overlayBlend={overlayBlend}
            onOverlayBlendChange={(id, blend) => setOverlayBlend((prev) => ({ ...prev, [id]: blend }))}
            rainMinimum={rainMinimum}
            onRainMinimumChange={(value) => setRainMinimum(sanitizeRainMinimum(value))}
            onAutoReduceVisAtNightChange={setAutoReduceVisAtNight}
            onFireHotspotEnabledChange={setFireHotspotEnabled}
            onFireHotspotMinBrightnessChange={setFireHotspotMinBrightness}
            onFireHotspotMinRedBlueDiffChange={setFireHotspotMinRedBlueDiff}
            onFireHotspotOpacityChange={setFireHotspotOpacity}
            onToggleOverlays={() => setIsOverlaysOpen((prev) => !prev)}
            onHdEnhanceEnabledChange={setHdEnhanceEnabled}
            onHdEnhanceHighlightProtectionChange={(value) => applyHdSliderChange(() => setHdEnhanceHighlightProtection(value))}
            onHdEnhanceLocalContrastChange={(value) => applyHdSliderChange(() => setHdEnhanceLocalContrast(value))}
            onHdEnhanceNoiseReductionChange={(value) => applyHdSliderChange(() => setHdEnhanceNoiseReduction(value))}
            onHdEnhancePresetChange={handleHdPresetChange}
            onHdEnhanceRadiusChange={(value) => applyHdSliderChange(() => setHdEnhanceRadius(value))}
            onHdEnhanceSaturationAdjustChange={(value) => applyHdSliderChange(() => setHdEnhanceSaturationAdjust(value))}
            onHdEnhanceShadowProtectionChange={(value) => applyHdSliderChange(() => setHdEnhanceShadowProtection(value))}
            onHdEnhanceSharpenChange={(value) => applyHdSliderChange(() => setHdEnhanceSharpen(value))}
            onHdEnhanceStrengthChange={(value) => applyHdSliderChange(() => setHdEnhanceStrength(value))}
            onIrStyleChange={setIrStyle}
            onMapOptionsChange={setMapOptions}
            onResetAdjustments={resetAdjustments}
            onRgbHdOpacityChange={setRgbHdOpacity}
            onRgbSaturationChange={setRgbSaturation}
            onSandwichOpacityChange={setSandwichOpacity}
            onToggleAdjustments={() => setIsAdjustmentsOpen((prev) => !prev)}
            onResetHdEnhancement={resetHdEnhancement}
            onVisBrightnessChange={setVisBrightness}
            onVisContrastChange={setVisContrast}
            rgbHdOpacity={rgbHdOpacity}
            rgbSaturation={rgbSaturation}
            sandwichOpacity={sandwichOpacity}
            solarElevation={solarElevation}
            t={t}
            theme={resolvedTheme}
            visBrightness={visBrightness}
            visContrast={visContrast}
          />
          </div>

          <div className="flex justify-end">
            <ZoomControl
              onZoomIn={() => map2Instance.current?.zoomIn()}
              onZoomOut={() => map2Instance.current?.zoomOut()}
              t={t}
              theme={resolvedTheme}
            />
          </div>
          </div>

          <div ref={map2Ref} className="w-full h-full bg-[#0a0a0a] !z-0" />

          {/* The animation plays as pre-rendered frames laid over the map rather than by moving
              the map's own time (issue #78). Driving Leaflet at 8 frames a second left the map
              blank 58% of the time — `setParams` drops every tile on each frame, and the grid
              never finishes coming back before the next one wipes it. These frames come from the
              very same renderer as the GIF export, so what you watch is what an export of the
              same range produces. */}
          {playbackUrls.length > 0 && (
            <img
              src={playbackUrls[Math.min(playbackIndex, playbackUrls.length - 1)]}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover z-[410] pointer-events-none select-none"
            />
          )}

          {playbackExitPrompt && (
            <PlaybackExitModal
              mode={playbackExitPrompt.mode}
              reason={playbackExitPrompt.reason}
              t={t}
              theme={resolvedTheme}
              onLeave={leavePlaybackAfterMove}
              onResume={resumePlaybackAfterMove}
            />
          )}

          <TimeDock
            autoUpdateEnabled={autoUpdateEnabled}
            currentTime={currentTime}
            isAtLatest={isAtLatest}
            isBackgroundRefreshing={isBackgroundRefresh && isMapLoading}
            isPlaying={isPlaying}
            isSyncingLatest={isJumpingToLatest}
            latestAvailableTime={latestAvailableTime}
            latestAvailableDatePart={latestAvailableDatePart}
            isAnimationPanelOpen={isAnimationPanelOpen}
            onAnimationPanelToggle={() => setIsAnimationPanelOpen((previous) => !previous)}
            playbackCustomDate={playbackRange.date}
            playbackCustomDayMaxStep={playbackRange.dayMaxStep}
            playbackCustomEndStep={playbackRange.endStep}
            playbackCustomStartStep={playbackRange.startStep}
            playbackFps={playbackFps}
            playbackFpsMax={MAX_PLAYBACK_FPS}
            playbackFpsMin={MIN_PLAYBACK_FPS}
            playbackFramePreview={playbackFramePreview}
            isPlaybackStale={isPlaybackStale}
            onPlaybackRelaunch={relaunchPlayback}
            gifColorCount={gifColorCount}
            gifDitherLevel={gifDitherLevel}
            gifFinalPauseMs={gifFinalPauseMs}
            gifPaletteMode={gifPaletteMode}
            webmQuality={webmQuality}
            onGifColorCountChange={playbackSettings.setGifColorCount}
            onGifDitherLevelChange={playbackSettings.setGifDitherLevel}
            onGifFinalPauseChange={playbackSettings.setGifFinalPauseMs}
            onGifPaletteModeChange={playbackSettings.setGifPaletteMode}
            onWebmQualityChange={playbackSettings.setWebmQuality}
            playbackSkippedCount={playbackSkippedCount}
            playbackDownloadFormat={playbackDownloadFormat}
            playbackDownloadProgress={playbackDownloadProgress}
            playbackFrames={playbackFrames}
            playbackIndex={playbackIndex}
            playbackPreload={playbackPreload}
            playbackBoomerang={playbackBoomerang}
            playbackPreset={playbackPreset}
            playbackQuality={playbackQuality}
            playbackQualityChoices={PLAYBACK_QUALITY_CHOICES}
            onAutoUpdateToggle={() => {
              // Only turning it back *on* matters: auto-update advancing the time is what would
              // pull the view out from under a running animation.
              const enabling = !autoUpdateEnabled;
              if (enabling && requestPlaybackExit(() => setAutoUpdateEnabled(true))) return;
              setAutoUpdateEnabled(enabling);
            }}
            onLatest={() => {
              if (requestPlaybackExit(() => { void jumpToLatest(); })) return;
              void jumpToLatest();
            }}
            onPlaybackCustomDateChange={playbackRange.setDate}
            onPlaybackCustomEndStepChange={playbackRange.setEndStep}
            onPlaybackCustomStartStepChange={playbackRange.setStartStep}
            onPlaybackFpsChange={playbackSettings.setPlaybackFps}
            onPlaybackDownload={(format) => { void downloadPlaybackAnimation(format); }}
            onPlaybackBoomerangToggle={() => playbackSettings.setPlaybackBoomerang((previous) => !previous)}
            onPlaybackPresetChange={playbackSettings.setPlaybackPreset}
            onPlaybackQualityChange={(quality) => playbackSettings.setPlaybackQuality(quality as PlaybackQuality)}
            onPlaybackSeek={seekPlayback}
            onPlaybackStop={closePlayback}
            onPlaybackToggle={togglePlayback}
            onTimeChange={handleTimeChange}
            t={t}
            theme={resolvedTheme}
          />

          {isImageryUnavailable && !isMapLoading && playbackUrls.length === 0 && (
            <ImageryUnavailableBanner onRetry={retryImagery} t={t} theme={resolvedTheme} />
          )}

          {isMapLoading && !isBackgroundRefresh && playbackUrls.length === 0 && (
            <div className="absolute inset-x-0 top-20 sm:top-24 z-[430] pointer-events-none flex justify-center px-3">
              <div className={`backdrop-blur-md border rounded-lg px-4 py-3 text-xs shadow-2xl w-[min(92vw,320px)] ${
                resolvedTheme === 'light'
                  ? 'bg-white/95 border-slate-300 text-slate-800'
                  : 'bg-black/65 border-white/15 text-slate-100'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-300" />
                    <span>{t('loadingTiles')}</span>
                  </div>
                  <span className="text-blue-200 font-mono tabular-nums">{loadingProgress}%</span>
                </div>

                <div className={`mt-2 h-1.5 w-full rounded overflow-hidden ${themedClass(resolvedTheme === 'light', 'bg-slate-300', 'bg-white/10')}`}>
                  <div
                    className="h-full bg-blue-400 transition-[width] duration-150"
                    style={{ width: `${loadingProgress}%` }}
                  />
                </div>

                {loadingTileCount > 0 && (
                  <div className={`mt-1 text-[11px] font-mono ${themedClass(resolvedTheme === 'light', 'text-slate-600', 'text-slate-300')}`}>{t('pendingTiles')}: {loadingTileCount}</div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      <HelpModal
        helpRef={helpRef}
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        shortcutsEnabled={shortcutsEnabled}
        onShortcutsEnabledChange={chooseShortcutsEnabled}
        t={t}
        theme={resolvedTheme}
      />
      <InfoModal infoRef={infoRef} isOpen={isInfoOpen} onClose={() => setIsInfoOpen(false)} t={t} theme={resolvedTheme} />

      <HeaderOverflowMenu
        isOpen={isOverflowMenuOpen}
        language={language}
        menuRef={overflowMenuRef}
        onClose={() => setIsOverflowMenuOpen(false)}
        onHelpClick={() => { setIsOverflowMenuOpen(false); setIsHelpOpen(true); }}
        onInfoClick={() => { setIsOverflowMenuOpen(false); setIsInfoOpen(true); }}
        onLanguageChange={chooseLanguage}
        onThemeModeChange={chooseThemeMode}
        t={t}
        theme={resolvedTheme}
        themeMode={themeMode}
      />

      {/* Live region: it has to exist before its text changes to be announced. States only, not the
          percentages, which would be read out continuously. */}
      <div role="status" className="sr-only">
        {shareToastMessage
          ?? (isExporting ? t('generating') : isMapLoading && !isBackgroundRefresh ? t('loadingTiles') : '')}
      </div>

      {shareToastMessage && (
        <div data-modal-exempt className={`fixed left-1/2 -translate-x-1/2 top-20 sm:top-24 z-[610] pointer-events-none px-4 py-2 text-xs rounded-md border shadow-xl backdrop-blur-md ${
          resolvedTheme === 'light'
            ? 'bg-white/95 border-slate-300 text-slate-800'
            : 'bg-black/70 border-white/15 text-slate-100'
        }`}>
          {shareToastMessage}
        </div>
      )}

      {errorMessage && (
        <ErrorToast message={errorMessage} onDismiss={() => setErrorMessage(null)} t={t} theme={resolvedTheme} />
      )}

      <ExportModal
        availableExportKinds={availableExportKinds}
        currentTime={currentTime}
        downloadProgress={downloadProgress}
        exportFormat={exportFormat}
        exportModalRef={exportModalRef}
        exportResolution={exportResolution}
        fireHotspotEnabled={fireHotspotEnabled}
        exportResolutionText={(() => {
          // The label follows the map size as it is when the modal renders.
          /* oxlint-disable react/refs */
          const container = map2Ref.current;
          if (!container) return `${exportResolution}x${exportResolution}`;
          const rect = container.getBoundingClientRect();
          const rawWidth = Math.max(64, Math.round(rect.width));
          const rawHeight = Math.max(64, Math.round(rect.height));
          const scale = exportResolution / Math.max(rawWidth, rawHeight);
          const width = Math.max(64, Math.round(rawWidth * scale));
          const height = Math.max(64, Math.round(rawHeight * scale));
          return `${width}x${height}`;
          /* oxlint-enable react/refs */
        })()}
        hdEnhanceEnabled={isHdActive}
        isExporting={isExporting}
        isNightFallbackActive={nightFallbackBase !== null}
        isFogStandInActive={fogStandInReason !== null}
        isOpen={isExportModalOpen}
        isPreviewLoading={isPreviewLoading}
        onClose={closeExportModal}
        onConfirmImage={() => {
          if (selectedExportKinds.length === 0) return;
          void downloadPack(selectedExportKinds);
        }}
        onExportFormatChange={setExportFormat}
        onExportResolutionChange={setExportResolution}
        onToggleImageKind={(kind, checked) => setSelectedExports((prev) => ({ ...prev, [kind]: checked }))}
        previewImages={previewImages}
        selectedExports={selectedExports}
        selectedExportKinds={selectedExportKinds}
        t={t}
        theme={resolvedTheme}
      />

      {/* Static stylesheet; per-render values are passed as CSS custom properties above. */}
      <style>{DYNAMIC_TILE_STYLES}</style>
    </div>
  );
}
