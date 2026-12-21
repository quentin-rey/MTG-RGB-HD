import type * as React from 'react';
import { Sliders } from 'lucide-react';

import {
  type ActiveLayers,
  IR_STYLES,
  themedClass,
  type IrStyle,
  type MapOptions,
} from '../dualMapViewerShared';
import type { Translator } from '../i18n';
import type { UiTheme } from './modal';

type AdjustmentsPanelProps = {
  activeLayers: ActiveLayers;
  adjustmentsRef: React.RefObject<HTMLDivElement | null>;
  /**
   * At night without IR the map shows GeoColour as published: nothing for RGB or VIS acts on
   * it, so those controls go, with one line saying why (rule 2).
   */
  isGeocolourNight: boolean;
  autoReduceVisAtNight: boolean;
  effectiveHybridVisOpacity: number;
  effectiveSandwichOpacity: number;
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
  isOpen: boolean;
  mapOptions: MapOptions;
  onAutoReduceVisAtNightChange: (value: boolean) => void;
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
  onReset: () => void;
  onRgbHdOpacityChange: (value: number) => void;
  onRgbSaturationChange: (value: number) => void;
  onSandwichOpacityChange: (value: number) => void;
  onToggle: () => void;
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

export function AdjustmentsPanel(props: AdjustmentsPanelProps) {
  const {
    activeLayers,
    adjustmentsRef,
    isGeocolourNight,
    autoReduceVisAtNight,
    effectiveHybridVisOpacity,
    effectiveSandwichOpacity,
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
    isOpen,
    mapOptions,
    onAutoReduceVisAtNightChange,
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
    onReset,
    onRgbHdOpacityChange,
    onRgbSaturationChange,
    onSandwichOpacityChange,
    onToggle,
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
  const isAnyBoundaryOverlayVisible = mapOptions.showBorders || mapOptions.showFranceDepartments;
  const sharedBoundaryOpacity = mapOptions.showBorders && mapOptions.showFranceDepartments
    ? (mapOptions.bordersOpacity + mapOptions.franceDepartmentsOpacity) / 2
    : mapOptions.showBorders
      ? mapOptions.bordersOpacity
      : mapOptions.franceDepartmentsOpacity;

  return (
    <div ref={adjustmentsRef}>
      <button
        onClick={onToggle}
        className={`flex items-center justify-center w-11 h-11 sm:w-8 sm:h-8 rounded-md border text-xs font-medium shadow-xl transition-colors backdrop-blur-md ${
          themedClass(isLight, 'bg-white/90 hover:bg-white border-slate-300', 'bg-black/60 hover:bg-black/80 border-white/10')
        } ${
          isOpen ? 'border-blue-500 text-blue-500' : themedClass(isLight, 'text-slate-700', 'text-white')
        }`}
        title={t('adjustmentsTooltip')}
      >
        <Sliders className="w-4 h-4" />
      </button>

      {isOpen && (
        <div
          className={`ui-scrollbar absolute right-0 top-20 w-[calc(100vw-2rem)] max-h-[calc(100dvh-26rem)] sm:top-full sm:mt-2 sm:w-[22rem] sm:max-h-[calc(100dvh-17rem)] lg:max-h-[72vh] backdrop-blur-md border rounded-lg shadow-2xl p-4 z-[500] overflow-auto ${
          themedClass(isLight, 'bg-white/95 border-slate-300 text-slate-700', 'bg-[#1a1a1a]/95 border-white/10 text-slate-200')
          }`}
        >
          <div className={`flex items-center justify-between mb-3 pb-2 ${themedClass(isLight, 'border-b border-slate-200', 'border-b border-white/5')}`}>
            <span className={`text-xs font-semibold tracking-wider uppercase ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('adjustmentsTitle')}</span>
            <button
              onClick={onReset}
              className="text-[10px] text-blue-400 hover:text-blue-300 transition-colors uppercase font-medium"
            >
              {t('reset')}
            </button>
          </div>

          <div className="space-y-4">
            <div className={`rounded-md border p-2.5 space-y-2 ${themedClass(isLight, 'border-slate-200 bg-slate-50', 'border-white/10 bg-black/20')}`}>
              <div className={`text-[11px] uppercase tracking-wide font-medium ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{t('mapLayers')}</div>
              <label className={`flex items-center gap-2 text-sm cursor-pointer transition-colors ${themedClass(isLight, 'text-slate-700 hover:text-slate-900', 'text-slate-300 hover:text-white')}`}>
                <input
                  type="checkbox"
                  checked={mapOptions.showBorders}
                  onChange={(e) => onMapOptionsChange({ ...mapOptions, showBorders: e.target.checked })}
                  className="w-4 h-4 rounded-sm accent-blue-500"
                />
                {t('borders')}
              </label>
              <label className={`flex items-center gap-2 text-sm cursor-pointer transition-colors ${themedClass(isLight, 'text-slate-700 hover:text-slate-900', 'text-slate-300 hover:text-white')}`}>
                <input
                  type="checkbox"
                  checked={mapOptions.showFranceDepartments}
                  onChange={(e) => onMapOptionsChange({ ...mapOptions, showFranceDepartments: e.target.checked })}
                  className="w-4 h-4 rounded-sm accent-blue-500"
                />
                {t('departments')}
              </label>
              {isAnyBoundaryOverlayVisible && (
                <div className="pl-6">
                  <div className="flex justify-between text-xs mb-1">
                    <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('boundariesOpacity')}</span>
                    <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(sharedBoundaryOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label={t('boundariesOpacity')}
                    min="0"
                    max="1"
                    step="0.05"
                    value={sharedBoundaryOpacity}
                    onChange={(e) => {
                      const nextOpacity = parseFloat(e.target.value);
                      onMapOptionsChange({
                        ...mapOptions,
                        bordersOpacity: nextOpacity,
                        franceDepartmentsOpacity: nextOpacity,
                      });
                    }}
                    className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                  />
                </div>
              )}
              <label className={`flex items-center gap-2 text-sm cursor-pointer transition-colors ${themedClass(isLight, 'text-slate-700 hover:text-slate-900', 'text-slate-300 hover:text-white')}`}>
                <input
                  type="checkbox"
                  checked={mapOptions.showCities}
                  onChange={(e) => onMapOptionsChange({ ...mapOptions, showCities: e.target.checked })}
                  className="w-4 h-4 rounded-sm accent-blue-500"
                />
                {t('cities')}
              </label>
              {mapOptions.showCities && (
                <div className="pl-6">
                  <div className="flex justify-between text-xs mb-1">
                    <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('cityDensity')}</span>
                    <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{mapOptions.cityDensity.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    aria-label={t('cityDensity')}
                    min="0.25"
                    max="3"
                    step="0.25"
                    value={mapOptions.cityDensity}
                    onChange={(e) => onMapOptionsChange({ ...mapOptions, cityDensity: parseFloat(e.target.value) })}
                    className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                  />
                </div>
              )}
            </div>

            {isGeocolourNight && (
              <p className={`text-[11px] leading-relaxed ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`} data-testid="adjustments-night-hint">
                {t('adjustmentsNightGeocolourHint')}
              </p>
            )}

            {activeLayers.vis && (
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('visContrastClouds')}</span>
                  <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{visContrast.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  aria-label={t('visContrastClouds')}
                  min="0.6"
                  max="2.0"
                  step="0.05"
                  value={visContrast}
                  onChange={(e) => onVisContrastChange(parseFloat(e.target.value))}
                  className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                />
              </div>
            )}

            {activeLayers.vis && (
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('visBrightnessClouds')}</span>
                  <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{visBrightness.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  aria-label={t('visBrightnessClouds')}
                  min="0.6"
                  max="1.8"
                  step="0.05"
                  value={visBrightness}
                  onChange={(e) => onVisBrightnessChange(parseFloat(e.target.value))}
                  className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                />
              </div>
            )}

            {activeLayers.rgb && (
              <div className={`pt-2 space-y-3 ${themedClass(isLight, 'border-t border-slate-200', 'border-t border-white/5')}`}>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('rgbSaturationColors')}</span>
                    <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(rgbSaturation * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label={t('rgbSaturationColors')}
                    min="0.5"
                    max="2.0"
                    step="0.05"
                    value={rgbSaturation}
                    onChange={(e) => onRgbSaturationChange(parseFloat(e.target.value))}
                    className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                  />
                </div>

                {activeLayers.vis && !activeLayers.ir && (
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('visContributionOnRgb')}</span>
                      <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(rgbHdOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      aria-label={t('visContributionOnRgb')}
                      min="0.1"
                      max="1.0"
                      step="0.05"
                      value={rgbHdOpacity}
                      onChange={(e) => onRgbHdOpacityChange(parseFloat(e.target.value))}
                      className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                    />
                  </div>
                )}

                {/* RGB+VIS only: see isHdEnhancementActive. */}
                {activeLayers.vis && !activeLayers.ir && (
                  <div className="space-y-2">
                    <p className={`text-[11px] ${themedClass(isLight, 'text-slate-500', 'text-slate-500')}`}>{t('fixedHdRender')}</p>
                    <label className={`flex items-center gap-2 text-sm cursor-pointer transition-colors ${themedClass(isLight, 'text-slate-700 hover:text-slate-900', 'text-slate-300 hover:text-white')}`}>
                      <input
                        type="checkbox"
                        checked={hdEnhanceEnabled}
                        onChange={(e) => onHdEnhanceEnabledChange(e.target.checked)}
                        className="w-4 h-4 rounded-sm accent-blue-500"
                      />
                      {t('hdAlgorithmicEnhancement')}
                    </label>
                    {hdEnhanceEnabled && (
                      <div className={`rounded-lg border p-3 space-y-3 ${themedClass(isLight, 'border-slate-200 bg-slate-50', 'border-white/10 bg-black/20')}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-semibold ${themedClass(isLight, 'text-slate-800', 'text-slate-200')}`}>{t('hdAlgorithmicEnhancement')}</span>
                          <button
                            type="button"
                            onClick={onResetHdEnhancement}
                            className="text-[10px] text-blue-400 hover:text-blue-300 transition-colors uppercase font-medium"
                          >
                            {t('hdEnhancementReset')}
                          </button>
                        </div>

                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementPreset')}</span>
                          </div>
                          <select
                            aria-label={t('hdEnhancementPreset')}
                            value={hdEnhancePreset}
                            onChange={(e) => onHdEnhancePresetChange(e.target.value as 'natural' | 'balanced' | 'punchy' | 'analyze' | 'custom')}
                            className={`w-full border rounded-md px-3 py-1.5 text-xs outline-none focus:border-blue-500 cursor-pointer ${
                              themedClass(isLight, 'bg-white border-slate-300 text-slate-900', 'bg-[#222] border-white/10 text-white')
                            }`}
                          >
                            <option value="natural">{t('hdEnhancementPresetNatural')}</option>
                            <option value="balanced">{t('hdEnhancementPresetBalanced')}</option>
                            <option value="punchy">{t('hdEnhancementPresetPunchy')}</option>
                            <option value="analyze">{t('hdEnhancementPresetAnalyze')}</option>
                                                      <option value="custom">{t('hdEnhancementPresetCustom')}</option>
                          </select>
                        </div>

                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementIntensity')}</span>
                            <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(hdEnhanceStrength * 100)}%</span>
                          </div>
                          <input type="range" aria-label={t('hdEnhancementIntensity')} min="0" max="1" step="0.05" value={hdEnhanceStrength} onChange={(e) => onHdEnhanceStrengthChange(parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`} />
                        </div>

                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementSharpen')}</span>
                            <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(hdEnhanceSharpen * 100)}%</span>
                          </div>
                          <input type="range" aria-label={t('hdEnhancementSharpen')} min="0" max="1" step="0.05" value={hdEnhanceSharpen} onChange={(e) => onHdEnhanceSharpenChange(parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`} />
                        </div>

                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementRadius')}</span>
                            <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{hdEnhanceRadius.toFixed(2)} px</span>
                          </div>
                          <input type="range" aria-label={t('hdEnhancementRadius')} min="0.5" max="3" step="0.1" value={hdEnhanceRadius} onChange={(e) => onHdEnhanceRadiusChange(parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`} />
                        </div>

                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementLocalContrast')}</span>
                            <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(hdEnhanceLocalContrast * 100)}%</span>
                          </div>
                          <input type="range" aria-label={t('hdEnhancementLocalContrast')} min="0" max="1" step="0.05" value={hdEnhanceLocalContrast} onChange={(e) => onHdEnhanceLocalContrastChange(parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`} />
                        </div>

                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementHighlightProtection')}</span>
                            <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(hdEnhanceHighlightProtection * 100)}%</span>
                          </div>
                          <input type="range" aria-label={t('hdEnhancementHighlightProtection')} min="0" max="1" step="0.05" value={hdEnhanceHighlightProtection} onChange={(e) => onHdEnhanceHighlightProtectionChange(parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`} />
                        </div>

                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementSaturationAdjust')}</span>
                            <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{hdEnhanceSaturationAdjust >= 0 ? `+${Math.round(hdEnhanceSaturationAdjust)}` : Math.round(hdEnhanceSaturationAdjust)}%</span>
                          </div>
                          <input type="range" aria-label={t('hdEnhancementSaturationAdjust')} min="-20" max="30" step="1" value={hdEnhanceSaturationAdjust} onChange={(e) => onHdEnhanceSaturationAdjustChange(parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`} />
                        </div>

                        <div className={`pt-1 border-t ${themedClass(isLight, 'border-slate-200', 'border-white/10')}`}>
                          <div className={`text-[11px] uppercase tracking-wide font-medium mb-2 ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{t('hdEnhancementAdvanced')}</div>

                          <div className="space-y-3">
                            <div>
                              <div className="flex justify-between text-xs mb-1">
                                <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementNoiseReduction')}</span>
                                <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(hdEnhanceNoiseReduction * 100)}%</span>
                              </div>
                              <input type="range" aria-label={t('hdEnhancementNoiseReduction')} min="0" max="1" step="0.05" value={hdEnhanceNoiseReduction} onChange={(e) => onHdEnhanceNoiseReductionChange(parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`} />
                            </div>

                            <div>
                              <div className="flex justify-between text-xs mb-1">
                                <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('hdEnhancementShadowProtection')}</span>
                                <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(hdEnhanceShadowProtection * 100)}%</span>
                              </div>
                              <input type="range" aria-label={t('hdEnhancementShadowProtection')} min="0" max="1" step="0.05" value={hdEnhanceShadowProtection} onChange={(e) => onHdEnhanceShadowProtectionChange(parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`} />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeLayers.ir && (
              <div className={`pt-2 ${themedClass(isLight, 'border-t border-slate-200', 'border-t border-white/5')}`}>
                <div className="space-y-3">
                  {activeLayers.vis && activeLayers.rgb && (
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('visContributionOnRgbIr')}</span>
                        <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(rgbHdOpacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        aria-label={t('visContributionOnRgbIr')}
                        min="0.1"
                        max="1.0"
                        step="0.05"
                        value={rgbHdOpacity}
                        onChange={(e) => onRgbHdOpacityChange(parseFloat(e.target.value))}
                        className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                      />
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('irStyle')}</span>
                    </div>
                    <select
                      aria-label={t('irStyle')}
                      value={irStyle}
                      onChange={(e) => onIrStyleChange(e.target.value as IrStyle)}
                      className={`w-full border rounded-md px-3 py-2 text-sm outline-none focus:border-blue-500 cursor-pointer ${
                        themedClass(isLight, 'bg-slate-100 border-slate-300 text-slate-900', 'bg-[#222] border-white/10 text-white')
                      }`}
                    >
                      {IR_STYLES.map((style) => (
                        <option key={style.id} value={style.id}>{t(style.labelKey)}</option>
                      ))}
                    </select>
                  </div>

                  {(activeLayers.vis || activeLayers.rgb) && (
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('irSandwichIntensity')}</span>
                        <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(sandwichOpacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        aria-label={t('irSandwichIntensity')}
                        min="0.1"
                        max="1.0"
                        step="0.05"
                        value={sandwichOpacity}
                        onChange={(e) => onSandwichOpacityChange(parseFloat(e.target.value))}
                        className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                      />
                    </div>
                  )}

                  {activeLayers.vis && activeLayers.ir && (
                    <label className={`flex items-center gap-2 text-sm cursor-pointer transition-colors ${themedClass(isLight, 'text-slate-700 hover:text-slate-900', 'text-slate-300 hover:text-white')}`}>
                      <input
                        type="checkbox"
                        checked={autoReduceVisAtNight}
                        onChange={(e) => onAutoReduceVisAtNightChange(e.target.checked)}
                        className="w-4 h-4 rounded-sm accent-blue-500"
                      />
                      {t('autoReduceVisAtNight')}
                    </label>
                  )}

                  {activeLayers.vis && (
                    <div className={`rounded-md border px-3 py-2 text-xs leading-relaxed ${themedClass(isLight, 'border-slate-200 bg-slate-50 text-slate-700', 'border-white/10 bg-black/20 text-slate-300')}`}>
                      <div>{t('sunAtCenter')}: <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{solarElevation.toFixed(1)}°</span></div>
                      {activeLayers.rgb ? (
                        <div>{t('effectiveVisContribution')}: <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(effectiveHybridVisOpacity * 100)}%</span></div>
                      ) : (
                        <div>{t('effectiveVisContribution')}: <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(effectiveSandwichOpacity * 100)}%</span></div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
