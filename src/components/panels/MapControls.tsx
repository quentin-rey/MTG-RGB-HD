import type * as React from 'react';
import { Minus, Plus, RefreshCw, X } from 'lucide-react';

import {
  type ActiveLayers,
  type BaseProduct,
  getSinglePanelTitle,
  type NightFallbackBase,
  type FogStandInReason,
  type OverlayId,
  NO_LAYERS,
  type OverlayOpacity,
  type OverlayBlend,
  type OverlayBlendSettings,
  themedClass,
  type IrStyle,
  type MapOptions,
} from '../dualMapViewerShared';
import type { Translator } from '../i18n';
import { AdjustmentsPanel } from './AdjustmentsPanel';
import { OverlaysPanel } from './OverlaysPanel';
import type { UiTheme } from './modal';

type ImageryUnavailableBannerProps = {
  onRetry: () => void;
  t: Translator;
  theme: UiTheme;
};

/**
 * Most tiles on screen failed, even after a retry (UX-01 in the audit). Without it the map just
 * stayed black. Where the loading indicator sits, which it replaces.
 */
export function ImageryUnavailableBanner(props: ImageryUnavailableBannerProps) {
  const { onRetry, t, theme } = props;
  const isLight = theme === 'light';

  return (
    // Centred on small screens, where the top of the map holds the layer and zoom buttons.
    <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 sm:top-24 sm:translate-y-0 z-[430] pointer-events-none flex justify-center px-3">
      <div
        role="alert"
        className={`pointer-events-auto backdrop-blur-md border rounded-lg pl-4 pr-2 py-2 text-xs shadow-2xl w-[min(92vw,360px)] flex items-center gap-3 ${
          themedClass(isLight, 'bg-white/95 border-amber-300 text-slate-800', 'bg-black/70 border-amber-400/40 text-slate-100')
        }`}
      >
        <span className="flex-1">{t('imageryUnavailable')}</span>
        <button
          type="button"
          onClick={onRetry}
          className={`shrink-0 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-medium ${
            themedClass(isLight, 'border-slate-300 bg-white hover:bg-slate-50', 'border-white/20 bg-white/10 hover:bg-white/15')
          }`}
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          {t('imageryRetry')}
        </button>
      </div>
    </div>
  );
}

type Map2TitleBadgeProps = {
  /** The layers drawn: none under a standalone product. */
  activeLayers: ActiveLayers;
  baseProduct: BaseProduct;
  /** What stands in for the selected layers at night, if anything. */
  nightFallbackBase: NightFallbackBase | null;
  /** Why GeoColour shows while fog is selected, if it does. */
  fogStandInReason: FogStandInReason | null;
  t: Translator;
  theme: UiTheme;
};

export function Map2TitleBadge(props: Map2TitleBadgeProps) {
  const { activeLayers, baseProduct, nightFallbackBase, fogStandInReason, t, theme } = props;
  const standInText = nightFallbackBase
    ? t(nightFallbackBase === 'geocolour' ? 'fallbackGeocolourNightActive' : 'fallbackIrNightActive')
    : fogStandInReason
      ? t(fogStandInReason === 'day' ? 'fallbackFogDay' : 'fallbackFogUnpublished')
      : null;
  const isLight = theme === 'light';

  return (
    <div className="pointer-events-none">
      <div className={`backdrop-blur-md px-3 py-1.5 rounded text-xs font-mono font-medium border shadow-xl ${
        themedClass(isLight, 'bg-white/95 border-slate-300 text-slate-900', 'bg-black/60 border-white/10 text-white')
      }`}>
        {baseProduct !== 'composite'
          ? `${t('panelLayerPrefix')} ${t('layerFog')}`
          : getSinglePanelTitle(activeLayers, {
            layerPrefix: t('panelLayerPrefix'),
            none: t('panelNone'),
            rgb: t('layerRgb'),
            vis: t('layerVis'),
            ir: t('layerIr'),
          })}
      </div>
      {standInText && (
        <div className={`mt-1.5 inline-flex items-center backdrop-blur-md px-2 py-1 rounded text-[10px] font-medium border shadow-xl ${
          isLight
            ? 'bg-blue-50 border-blue-300 text-blue-700'
            : 'bg-black/60 border-blue-400/35 text-blue-200'
        }`}>
          {standInText}
        </div>
      )}
    </div>
  );
}

type ZoomControlProps = {
  onZoomIn: () => void;
  onZoomOut: () => void;
  t: Translator;
  theme: UiTheme;
};

export function ZoomControl(props: ZoomControlProps) {
  const { onZoomIn, onZoomOut, t, theme } = props;
  const isLight = theme === 'light';
  const buttonClass = `flex items-center justify-center w-11 h-11 sm:w-8 sm:h-8 rounded-md border shadow-xl transition-colors backdrop-blur-md ${
    themedClass(isLight, 'bg-white/90 hover:bg-white border-slate-300 text-slate-700', 'bg-black/60 hover:bg-black/80 border-white/10 text-white')
  }`;

  return (
    <div className="pointer-events-auto flex flex-col gap-2">
      <button onClick={onZoomIn} className={buttonClass} title={t('zoomIn')}>
        <Plus className="w-4 h-4" />
      </button>
      <button onClick={onZoomOut} className={buttonClass} title={t('zoomOut')}>
        <Minus className="w-4 h-4" />
      </button>
    </div>
  );
}

type Map2ControlBarProps = {
  /** The RGB/VIS/IR selection, kept while another product is shown. */
  activeLayers: ActiveLayers;
  baseProduct: BaseProduct;
  /** What is drawn (`NO_LAYERS` under a standalone product): the adjustments follow it. */
  renderedLayers: ActiveLayers;
  onBaseProductChange: (product: BaseProduct) => void;
  /** True while an animation covers the map: the bar is unreachable rather than merely unseen. */
  isLocked: boolean;
  adjustmentsRef: React.RefObject<HTMLDivElement | null>;
  /** GeoColour stands in for the composite tonight: see `AdjustmentsPanel`. */
  isGeocolourNight: boolean;
  autoReduceVisAtNight: boolean;
  effectiveHybridVisOpacity: number;
  effectiveSandwichOpacity: number;
  fireHotspotEnabled: boolean;
  fireHotspotMinBrightness: number;
  fireHotspotMinRedBlueDiff: number;
  fireHotspotOpacity: number;
  overlaysRef: React.RefObject<HTMLDivElement | null>;
  hdEnhanceEnabled: boolean;
  hdEnhanceHighlightProtection: number;
  hdEnhanceLocalContrast: number;
  hdEnhanceNoiseReduction: number;
  hdEnhancePreset: 'natural' | 'balanced' | 'punchy' | 'analyze' | 'custom';
  hdEnhanceRadius: number;
  hdEnhanceSaturationAdjust: number;
  hdEnhanceShadowProtection: number;
  hdEnhanceSharpen: number;
  hdEnhanceStrength: number;
  irStyle: IrStyle;
  isAdjustmentsOpen: boolean;
  isOverlaysOpen: boolean;
  mapOptions: MapOptions;
  /** The time on screen: an overlay without an image then cannot be switched on. */
  currentTime: string;
  overlays: OverlayId[];
  onOverlaysChange: (next: OverlayId[]) => void;
  overlayOpacity: OverlayOpacity;
  onOverlayOpacityChange: (id: OverlayId, value: number) => void;
  overlayBlend: OverlayBlendSettings;
  onOverlayBlendChange: (id: OverlayId, blend: OverlayBlend) => void;
  rainMinimum: number;
  onRainMinimumChange: (value: number) => void;
  onActiveLayersChange: (next: ActiveLayers) => void;
  onAutoReduceVisAtNightChange: (value: boolean) => void;
  onFireHotspotEnabledChange: (value: boolean) => void;
  onFireHotspotMinBrightnessChange: (value: number) => void;
  onFireHotspotMinRedBlueDiffChange: (value: number) => void;
  onFireHotspotOpacityChange: (value: number) => void;
  onToggleOverlays: () => void;
  onHdEnhanceEnabledChange: (value: boolean) => void;
  onHdEnhanceHighlightProtectionChange: (value: number) => void;
  onHdEnhanceLocalContrastChange: (value: number) => void;
  onHdEnhanceNoiseReductionChange: (value: number) => void;
  onHdEnhancePresetChange: (value: 'natural' | 'balanced' | 'punchy' | 'analyze' | 'custom') => void;
  onHdEnhanceRadiusChange: (value: number) => void;
  onHdEnhanceSaturationAdjustChange: (value: number) => void;
  onHdEnhanceShadowProtectionChange: (value: number) => void;
  onHdEnhanceSharpenChange: (value: number) => void;
  onHdEnhanceStrengthChange: (value: number) => void;
  onIrStyleChange: (value: IrStyle) => void;
  onMapOptionsChange: (next: MapOptions) => void;
  onResetAdjustments: () => void;
  onRgbHdOpacityChange: (value: number) => void;
  onRgbSaturationChange: (value: number) => void;
  onSandwichOpacityChange: (value: number) => void;
  onToggleAdjustments: () => void;
  onResetHdEnhancement: () => void;
  onVisBrightnessChange: (value: number) => void;
  onVisContrastChange: (value: number) => void;
  rgbHdOpacity: number;
  rgbSaturation: number;
  sandwichOpacity: number;
  solarElevation: number;
  t: Translator;
  theme: UiTheme;
  visBrightness: number;
  visContrast: number;
};

export function Map2ControlBar(props: Map2ControlBarProps) {
  const {
    activeLayers,
    baseProduct,
    renderedLayers,
    onBaseProductChange,
    isLocked,
    adjustmentsRef,
    isGeocolourNight,
    autoReduceVisAtNight,
    effectiveHybridVisOpacity,
    effectiveSandwichOpacity,
    fireHotspotEnabled,
    fireHotspotMinBrightness,
    fireHotspotMinRedBlueDiff,
    fireHotspotOpacity,
    overlaysRef,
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
    isAdjustmentsOpen,
    isOverlaysOpen,
    mapOptions,
    currentTime,
    overlays,
    onOverlaysChange,
    overlayOpacity,
    onOverlayOpacityChange,
    overlayBlend,
    onOverlayBlendChange,
    rainMinimum,
    onRainMinimumChange,
    onActiveLayersChange,
    onAutoReduceVisAtNightChange,
    onFireHotspotEnabledChange,
    onFireHotspotMinBrightnessChange,
    onFireHotspotMinRedBlueDiffChange,
    onFireHotspotOpacityChange,
    onToggleOverlays,
    onHdEnhanceEnabledChange,
    onHdEnhanceHighlightProtectionChange,
    onHdEnhanceLocalContrastChange,
    onHdEnhanceNoiseReductionChange,
    onHdEnhancePresetChange,
    onHdEnhanceRadiusChange,
    onHdEnhanceSaturationAdjustChange,
    onHdEnhanceShadowProtectionChange,
    onHdEnhanceSharpenChange,
    onHdEnhanceStrengthChange,
    onIrStyleChange,
    onMapOptionsChange,
    onResetAdjustments,
    onRgbHdOpacityChange,
    onRgbSaturationChange,
    onSandwichOpacityChange,
    onToggleAdjustments,
    onResetHdEnhancement,
    onVisBrightnessChange,
    onVisContrastChange,
    rgbHdOpacity,
    rgbSaturation,
    sandwichOpacity,
    solarElevation,
    t,
    theme,
    visBrightness,
    visContrast,
  } = props;
  const isLight = theme === 'light';

  const isComposite = baseProduct === 'composite';
  const toggleLayer = (key: keyof ActiveLayers) => {
    // From another product, a layer button goes back to the composite with that layer alone: the
    // buttons all looked off, so what was clicked is what comes on.
    if (!isComposite) {
      onActiveLayersChange({ rgb: false, vis: false, ir: false, [key]: true });
      onBaseProductChange('composite');
      return;
    }
    const next = { ...activeLayers, [key]: !activeLayers[key] };
    if (!next.rgb && !next.vis && !next.ir) return;
    onActiveLayersChange(next);
  };
  const isLayerOn = (key: keyof ActiveLayers) => isComposite && activeLayers[key];

  return (
    /*
     * `inert` while an animation plays. The rendered frames sit above this bar (z-410 against
     * z-400) so none of it can be seen, but they are `pointer-events-none` so every click went
     * straight through to controls the user could no longer see — opening the adjustments panel,
     * which is itself hidden, changed state with no feedback whatsoever. `inert` blocks the
     * pointer, the keyboard and the accessibility tree in one attribute, which is the honest
     * treatment for something invisible.
     */
    <div
      inert={isLocked}
      className={`relative ml-auto pointer-events-auto flex items-center gap-2 flex-wrap justify-end ${
        isLocked ? 'opacity-0' : ''
      }`}
    >
      <div className={`flex items-center gap-1 backdrop-blur-md p-1 rounded-md border shadow-xl ${
        themedClass(isLight, 'bg-white/95 border-slate-300', 'bg-black/60 border-white/10')
      }`}>
        <button
          onClick={() => toggleLayer('rgb')}
          aria-pressed={isLayerOn('rgb')}
          className={`px-2.5 py-1.5 rounded text-[11px] sm:text-xs font-medium transition-colors ${
            isLayerOn('rgb')
              ? 'bg-blue-500 text-white'
              : isLight
                ? 'text-slate-700 hover:bg-slate-200'
                : 'text-slate-200 hover:bg-white/10'
          }`}
          title={t('toggleRgb')}
        >
          RGB
        </button>
        <button
          onClick={() => toggleLayer('vis')}
          aria-pressed={isLayerOn('vis')}
          className={`px-2.5 py-1.5 rounded text-[11px] sm:text-xs font-medium transition-colors ${
            isLayerOn('vis')
              ? 'bg-blue-500 text-white'
              : isLight
                ? 'text-slate-700 hover:bg-slate-200'
                : 'text-slate-200 hover:bg-white/10'
          }`}
          title={t('toggleVis')}
        >
          VIS
        </button>
        <button
          onClick={() => toggleLayer('ir')}
          aria-pressed={isLayerOn('ir')}
          className={`px-2.5 py-1.5 rounded text-[11px] sm:text-xs font-medium transition-colors ${
            isLayerOn('ir')
              ? 'bg-blue-500 text-white'
              : isLight
                ? 'text-slate-700 hover:bg-slate-200'
                : 'text-slate-200 hover:bg-white/10'
          }`}
          title={t('toggleIr')}
        >
          IR
        </button>
        {/* Exclusive: fog shown alone. Clicking it again does nothing; a layer button leaves it.
            GeoColour has no button: it comes in by itself at night. */}
        <button
          onClick={() => onBaseProductChange('fog')}
          aria-pressed={baseProduct === 'fog'}
          className={`px-2.5 py-1.5 rounded text-[11px] sm:text-xs font-medium transition-colors ${
            baseProduct === 'fog'
              ? 'bg-blue-500 text-white'
              : isLight
                ? 'text-slate-700 hover:bg-slate-200'
                : 'text-slate-200 hover:bg-white/10'
          }`}
          title={t('toggleFog')}
        >
          FOG
        </button>
      </div>

      <AdjustmentsPanel
        activeLayers={isGeocolourNight ? NO_LAYERS : renderedLayers}
        isGeocolourNight={isGeocolourNight}
        adjustmentsRef={adjustmentsRef}
        autoReduceVisAtNight={autoReduceVisAtNight}
        effectiveHybridVisOpacity={effectiveHybridVisOpacity}
        effectiveSandwichOpacity={effectiveSandwichOpacity}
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
        isOpen={isAdjustmentsOpen}
        mapOptions={mapOptions}
        onAutoReduceVisAtNightChange={onAutoReduceVisAtNightChange}
        onHdEnhanceEnabledChange={onHdEnhanceEnabledChange}
        onHdEnhanceHighlightProtectionChange={onHdEnhanceHighlightProtectionChange}
        onHdEnhanceLocalContrastChange={onHdEnhanceLocalContrastChange}
        onHdEnhanceNoiseReductionChange={onHdEnhanceNoiseReductionChange}
        onHdEnhancePresetChange={onHdEnhancePresetChange}
        onHdEnhanceRadiusChange={onHdEnhanceRadiusChange}
        onHdEnhanceSaturationAdjustChange={onHdEnhanceSaturationAdjustChange}
        onHdEnhanceShadowProtectionChange={onHdEnhanceShadowProtectionChange}
        onHdEnhanceSharpenChange={onHdEnhanceSharpenChange}
        onHdEnhanceStrengthChange={onHdEnhanceStrengthChange}
        onIrStyleChange={onIrStyleChange}
        onMapOptionsChange={onMapOptionsChange}
        onReset={onResetAdjustments}
        onRgbHdOpacityChange={onRgbHdOpacityChange}
        onRgbSaturationChange={onRgbSaturationChange}
        onSandwichOpacityChange={onSandwichOpacityChange}
        onToggle={onToggleAdjustments}
        onResetHdEnhancement={onResetHdEnhancement}
        onVisBrightnessChange={onVisBrightnessChange}
        onVisContrastChange={onVisContrastChange}
        rgbHdOpacity={rgbHdOpacity}
        rgbSaturation={rgbSaturation}
        sandwichOpacity={sandwichOpacity}
        solarElevation={solarElevation}
        t={t}
        theme={theme}
        visBrightness={visBrightness}
        visContrast={visContrast}
      />

      {/* AdjustmentsPanel and OverlaysPanel both render `absolute right-0 top-20 w-[calc(100vw-2rem)]`
          dropdowns, but neither has its own `position: relative` wrapper anymore — that wrapper used
          to be each button's own ~40px box, so only whichever of the two was last in this row had its
          `right-0` actually coincide with the row's true right edge; the other's ~full-viewport-width
          dropdown was anchored one button-width too far left, pushing its own left edge off-screen
          (this is what read as "part of the panel is hidden on mobile" — reordering once "fixed" it
          for whichever panel happened to move last, silently reintroducing it on the other). Both
          dropdowns now resolve against the shared `relative` row container above instead, so render
          order here no longer affects either one's anchoring. */}
      <OverlaysPanel
        fireHotspotEnabled={fireHotspotEnabled}
        fireHotspotMinBrightness={fireHotspotMinBrightness}
        fireHotspotMinRedBlueDiff={fireHotspotMinRedBlueDiff}
        fireHotspotOpacity={fireHotspotOpacity}
        overlaysRef={overlaysRef}
        isOpen={isOverlaysOpen}
        onEnabledChange={onFireHotspotEnabledChange}
        onMinBrightnessChange={onFireHotspotMinBrightnessChange}
        onMinRedBlueDiffChange={onFireHotspotMinRedBlueDiffChange}
        onOpacityChange={onFireHotspotOpacityChange}
        onToggle={onToggleOverlays}
        currentTime={currentTime}
        overlays={overlays}
        onOverlaysChange={onOverlaysChange}
        overlayOpacity={overlayOpacity}
        onOverlayOpacityChange={onOverlayOpacityChange}
        overlayBlend={overlayBlend}
        onOverlayBlendChange={onOverlayBlendChange}
        rainMinimum={rainMinimum}
        onRainMinimumChange={onRainMinimumChange}
        t={t}
        theme={theme}
      />
    </div>
  );
}

type ErrorToastProps = {
  message: string;
  onDismiss: () => void;
  t: Translator;
  theme: UiTheme;
};

/**
 * An error stays until it is dismissed, unlike the share toast: the user has to be able to read
 * it. It replaced `window.alert`, which blocked the page and ignored the theme.
 */
export function ErrorToast(props: ErrorToastProps) {
  const { message, onDismiss, t, theme } = props;
  const isLight = theme === 'light';

  return (
    <div
      role="alert"
      data-testid="app-error"
      data-modal-exempt
      className={`fixed left-1/2 -translate-x-1/2 top-3 sm:top-24 z-[620] w-[calc(100%-2rem)] max-w-md flex items-start gap-3 pl-4 pr-2 py-2.5 text-sm rounded-md border shadow-xl backdrop-blur-md ${
        themedClass(isLight, 'bg-red-50/95 border-red-300 text-red-900', 'bg-red-950/85 border-red-400/40 text-red-100')
      }`}
    >
      <span className="flex-1 pt-0.5">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('close')}
        className={`shrink-0 rounded p-1 ${themedClass(isLight, 'hover:bg-red-100', 'hover:bg-white/10')}`}
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}
