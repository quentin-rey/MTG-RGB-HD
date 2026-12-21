import type * as React from 'react';
import { Layers } from 'lucide-react';

import {
  getDrawnOverlays,
  isOverlayAvailableAt,
  OVERLAY_IDS,
  OVERLAYS,
  type OverlayId,
  type OverlayOpacity,
  type OverlayBlend,
  type OverlayBlendSettings,
  OVERLAY_BLENDS,
  RAIN_MINIMUM_STEPS,
  ADJUSTMENT_LIMITS,
  sanitizeOverlays,
  themedClass,
} from '../dualMapViewerShared';
import type { Translator } from '../i18n';
import type { UiTheme } from './modal';

const OVERLAY_TEXT_KEYS = {
  precipitation: { label: 'overlayPrecipitation', unit: 'overlayPrecipitationUnit', icon: '🌧', dotClass: 'bg-emerald-400' },
  lightning: { label: 'overlayLightning', unit: 'overlayLightningUnit', icon: '⚡', dotClass: 'bg-yellow-300' },
} as const satisfies Record<OverlayId, { label: string; unit: string; icon: string; dotClass: string }>;

/** The scale EUMETSAT draws the layer with (its GetLegendGraphic), so the colours read the same. */
const OVERLAY_LEGENDS: Record<OverlayId, { gradient: string; ticks: Array<{ at: number; label: string }> }> = {
  precipitation: {
    // Sampled from the legend image: eleven classes, green to blue to purple, laid out as drawn there.
    gradient: 'linear-gradient(to right, #ccffcc 0% 3.7%, #99e699 3.7% 7.8%, #66cc66 7.8% 13.6%, #33b333 13.6% 19.3%, #3399cc 19.3% 29%, #3366ff 29% 38.7%, #0000ff 38.7% 48.1%, #6600cc 48.1% 57.8%, #9933cc 57.8% 77%, #cc0099 77% 96.3%, #800080 96.3% 100%)',
    ticks: [
      { at: 0, label: '0' },
      { at: 7.4, label: '4' },
      { at: 19.1, label: '10' },
      { at: 38.7, label: '20' },
      { at: 57.8, label: '30' },
      { at: 77, label: '40' },
      { at: 100, label: '50+' },
    ],
  },
  lightning: {
    // Sampled from the legend image: yellow-orange-red, logarithmic from 1 to 20 and more.
    gradient: 'linear-gradient(to right, #ffffc9 0%, #ffeda2 10%, #fed16d 27%, #fd8339 53%, #eb2b20 72%, #c90822 85%, #ac0026 93%, #8b0026 100%)',
    ticks: [{ at: 0, label: '1' }, { at: 53, label: '10' }, { at: 100, label: '20+' }],
  },
};

/** Where each rain class after the first starts on the scale above, in %: `RAIN_MINIMUM_STEPS` from 2 on. */
const RAIN_STEP_POSITIONS = [0, 3.7, 7.8, 13.6, 19.3, 29, 38.7, 48.1, 57.8, 77, 96.3];

const OVERLAY_BLEND_TEXT_KEYS = {
  normal: 'overlayBlendNormal',
  multiply: 'overlayBlendMultiply',
} as const satisfies Record<OverlayBlend, string>;

function formatArchiveStart(archiveStart: string): string {
  const [year, month, day] = archiveStart.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

function OverlayLegend(props: {
  id: OverlayId;
  opacity: number;
  onOpacityChange: (value: number) => void;
  blend: OverlayBlend;
  onBlendChange: (blend: OverlayBlend) => void;
  rainMinimum: number;
  onRainMinimumChange: (value: number) => void;
  t: Translator;
  isLight: boolean;
}) {
  const { id, opacity, onOpacityChange, blend, onBlendChange, rainMinimum, onRainMinimumChange, t, isLight } = props;
  const legend = OVERLAY_LEGENDS[id];
  const overlayName = t(OVERLAY_TEXT_KEYS[id].label);
  const opacityLabel = `${t('overlayOpacity')} (${overlayName})`;
  const rainStepIndex = Math.max(0, RAIN_MINIMUM_STEPS.indexOf(rainMinimum));
  const hiddenWidth = id === 'precipitation' ? RAIN_STEP_POSITIONS[rainStepIndex] : 0;
  const rainMinimumText = rainMinimum === 0 ? t('rainMinimumAll') : `≥ ${rainMinimum} mm/h`;
  const mutedText = themedClass(isLight, 'text-slate-500', 'text-slate-400');
  const valueText = `font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`;
  const rangeClass = `w-full h-1 rounded-lg appearance-none cursor-pointer accent-blue-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`;
  return (
    <div className="pl-6 pt-1" data-testid={`overlay-legend-${id}`}>
      <div className="relative h-2 rounded-sm overflow-hidden" style={{ background: legend.gradient }} aria-hidden="true">
        {/* The classes the threshold hides, greyed out on the scale. */}
        {hiddenWidth > 0 && (
          <div
            data-testid="rain-hidden-classes"
            className={`absolute inset-y-0 left-0 ${themedClass(isLight, 'bg-white/80', 'bg-slate-900/80')}`}
            style={{ width: `${hiddenWidth}%` }}
          />
        )}
      </div>
      <div className={`relative h-4 text-[10px] font-mono ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>
        {legend.ticks.map((tick) => (
          <span
            key={tick.label}
            className="absolute top-0.5"
            style={tick.at === 0 ? { left: 0 } : tick.at === 100 ? { right: 0 } : { left: `${tick.at}%`, transform: 'translateX(-50%)' }}
          >
            {tick.label}
          </span>
        ))}
      </div>
      <div className={`text-[11px] ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{t(OVERLAY_TEXT_KEYS[id].unit)}</div>
      <div className="pt-2">
        <div className="flex justify-between text-xs mb-1">
          <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('overlayOpacity')}</span>
          <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(opacity * 100)}%</span>
        </div>
        <input
          type="range"
          aria-label={opacityLabel}
          min={ADJUSTMENT_LIMITS.overlayOpacity[0]}
          max={ADJUSTMENT_LIMITS.overlayOpacity[1]}
          step="0.05"
          value={opacity}
          onChange={(e) => onOpacityChange(parseFloat(e.target.value))}
          className={rangeClass}
        />
      </div>
      {id === 'precipitation' && (
        <div className="pt-2">
          <div className="flex justify-between text-xs mb-1">
            <span className={mutedText} title={t('rainMinimumHint')}>{t('rainMinimum')}</span>
            <span className={valueText}>{rainMinimumText}</span>
          </div>
          <input
            type="range"
            aria-label={`${t('rainMinimum')} (${overlayName})`}
            min={0}
            max={RAIN_MINIMUM_STEPS.length - 1}
            step="1"
            value={rainStepIndex}
            aria-valuetext={rainMinimumText}
            onChange={(e) => onRainMinimumChange(RAIN_MINIMUM_STEPS[parseInt(e.target.value, 10)] ?? 0)}
            className={rangeClass}
          />
        </div>
      )}
      <div className="pt-2 flex items-center justify-between gap-2 text-xs">
        <span className={mutedText} title={t('overlayBlendHint')}>{t('overlayBlend')}</span>
        <div role="group" aria-label={`${t('overlayBlend')} (${overlayName})`} className={`flex rounded-md border overflow-hidden ${themedClass(isLight, 'border-slate-300', 'border-white/10')}`}>
          {OVERLAY_BLENDS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={blend === option}
              onClick={() => onBlendChange(option)}
              className={`px-2 py-1 transition-colors ${
                blend === option
                  ? 'bg-blue-500 text-white'
                  : themedClass(isLight, 'text-slate-700 hover:bg-slate-100', 'text-slate-300 hover:bg-white/10')
              }`}
            >
              {t(OVERLAY_BLEND_TEXT_KEYS[option])}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

type OverlaysPanelProps = {
  /** The time on screen: an overlay without an image then cannot be switched on. */
  currentTime: string;
  fireHotspotEnabled: boolean;
  fireHotspotMinBrightness: number;
  fireHotspotMinRedBlueDiff: number;
  fireHotspotOpacity: number;
  overlaysRef: React.RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  onEnabledChange: (value: boolean) => void;
  onMinBrightnessChange: (value: number) => void;
  onMinRedBlueDiffChange: (value: number) => void;
  onOpacityChange: (value: number) => void;
  onOverlaysChange: (next: OverlayId[]) => void;
  onToggle: () => void;
  overlays: OverlayId[];
  overlayOpacity: OverlayOpacity;
  onOverlayOpacityChange: (id: OverlayId, value: number) => void;
  overlayBlend: OverlayBlendSettings;
  onOverlayBlendChange: (id: OverlayId, blend: OverlayBlend) => void;
  rainMinimum: number;
  onRainMinimumChange: (value: number) => void;
  t: Translator;
  theme: UiTheme;
};

/**
 * Everything laid over the imagery, in one button: fires, computed here from Fire Temperature
 * RGB, and the `OVERLAYS` from EUMETSAT (rain, lightning). One button whatever their number keeps the
 * 375 px bar from growing with each new overlay. It turns blue while anything is drawn, with one
 * dot per overlay on.
 */
export function OverlaysPanel(props: OverlaysPanelProps) {
  const {
    currentTime,
    fireHotspotEnabled,
    fireHotspotMinBrightness,
    fireHotspotMinRedBlueDiff,
    fireHotspotOpacity,
    overlaysRef,
    isOpen,
    onEnabledChange,
    onMinBrightnessChange,
    onMinRedBlueDiffChange,
    onOpacityChange,
    onOverlaysChange,
    onToggle,
    overlays,
    overlayOpacity,
    onOverlayOpacityChange,
    overlayBlend,
    onOverlayBlendChange,
    rainMinimum,
    onRainMinimumChange,
    t,
    theme,
  } = props;
  const isLight = theme === 'light';
  const drawnOverlays = getDrawnOverlays(overlays, currentTime);
  const dots = [
    ...(fireHotspotEnabled ? [{ key: 'fire', className: 'bg-orange-400' }] : []),
    ...drawnOverlays.map((id) => ({ key: id, className: OVERLAY_TEXT_KEYS[id].dotClass })),
  ];
  const isAnythingOn = dots.length > 0;
  const sectionClass = `pt-3 space-y-3 ${themedClass(isLight, 'border-t border-slate-200', 'border-t border-white/5')}`;
  const labelClass = `flex items-center gap-2 text-sm font-medium cursor-pointer transition-colors ${themedClass(isLight, 'text-slate-800 hover:text-slate-950', 'text-slate-200 hover:text-white')}`;

  return (
    <div ref={overlaysRef}>
      <button
        onClick={onToggle}
        className={`relative flex items-center justify-center w-11 h-11 sm:w-8 sm:h-8 rounded-md border text-xs font-medium shadow-xl transition-colors backdrop-blur-md ${
          isAnythingOn
            ? 'bg-blue-500 border-blue-500 text-white hover:bg-blue-600'
            : themedClass(
              isLight,
              'bg-white/90 hover:bg-white border-slate-300 text-slate-700',
              'bg-black/60 hover:bg-black/80 border-white/10 text-white',
            )
        } ${isOpen ? 'ring-2 ring-offset-1 ring-blue-400' : ''}`}
        title={t('toggleOverlays')}
        aria-label={t('overlaysTitle')}
        aria-expanded={isOpen}
      >
        <Layers className="w-4 h-4" aria-hidden="true" />
        {isAnythingOn && (
          <span className="absolute bottom-1 right-1 sm:bottom-0.5 sm:right-0.5 flex gap-0.5" data-testid="overlay-dots">
            {dots.map((dot) => (
              <span key={dot.key} className={`w-2 h-2 sm:w-1.5 sm:h-1.5 rounded-full ring-1 ring-white/80 ${dot.className}`} />
            ))}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className={`ui-scrollbar absolute right-0 top-20 w-[calc(100vw-2rem)] max-h-[calc(100dvh-26rem)] sm:top-full sm:mt-2 sm:w-[20rem] sm:max-h-[calc(100dvh-17rem)] lg:max-h-[72vh] backdrop-blur-md border rounded-lg shadow-2xl p-4 z-[500] overflow-auto ${
            themedClass(isLight, 'bg-white/95 border-slate-300 text-slate-700', 'bg-[#1a1a1a]/95 border-white/10 text-slate-200')
          }`}
        >
          <div className={`flex items-center justify-between mb-3 pb-2 ${themedClass(isLight, 'border-b border-slate-200', 'border-b border-white/5')}`}>
            <span className={`text-xs font-semibold tracking-wider uppercase ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('overlaysTitle')}</span>
          </div>

          <div className="space-y-3">
            {/* The switches first, so every overlay shows on a phone without scrolling; the fire
                thresholds, the long part, come after them. */}
            <div className="space-y-3">
              <label className={labelClass}>
                <input
                  type="checkbox"
                  checked={fireHotspotEnabled}
                  onChange={(e) => onEnabledChange(e.target.checked)}
                  className="w-4 h-4 rounded-sm accent-orange-500"
                />
                <span aria-hidden="true">🔥</span>
                {t('fireHotspotSectionTitle')}
              </label>
              {OVERLAY_IDS.map((id) => {
                const isAvailable = isOverlayAvailableAt(id, currentTime);
                const isOn = overlays.includes(id);
                const unavailableText = t('overlayUnavailableBefore').replace('{date}', formatArchiveStart(OVERLAYS[id].archiveStart));
                return (
                  <div key={id} className="space-y-2">
                    <label
                      className={isAvailable ? labelClass : `flex items-center gap-2 text-sm font-medium ${themedClass(isLight, 'text-slate-400', 'text-slate-500')}`}
                      title={isAvailable ? undefined : unavailableText}
                    >
                      <input
                        type="checkbox"
                        checked={isOn && isAvailable}
                        disabled={!isAvailable}
                        onChange={(e) => onOverlaysChange(sanitizeOverlays(
                          e.target.checked ? [...overlays, id] : overlays.filter((other) => other !== id),
                        ))}
                        className="w-4 h-4 rounded-sm accent-blue-500"
                      />
                      <span aria-hidden="true">{OVERLAY_TEXT_KEYS[id].icon}</span>
                      {t(OVERLAY_TEXT_KEYS[id].label)}
                    </label>
                    {!isAvailable && (
                      <div className={`text-[11px] ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{unavailableText}</div>
                    )}
                    {isOn && isAvailable && (
                      <OverlayLegend
                        id={id}
                        opacity={overlayOpacity[id]}
                        onOpacityChange={(value) => onOverlayOpacityChange(id, value)}
                        blend={overlayBlend[id]}
                        onBlendChange={(value) => onOverlayBlendChange(id, value)}
                        rainMinimum={rainMinimum}
                        onRainMinimumChange={onRainMinimumChange}
                        t={t}
                        isLight={isLight}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {fireHotspotEnabled && (
              <div className={sectionClass}>
                <div className={`text-[11px] uppercase tracking-wide font-medium ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{t('fireHotspotSectionTitle')}</div>
                <p className={`text-[11px] leading-relaxed ${themedClass(isLight, 'text-slate-500', 'text-slate-500')}`}>{t('fireHotspotSectionHint')}</p>
                <div className="space-y-4">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('fireHotspotOpacity')}</span>
                      <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(fireHotspotOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      aria-label={t('fireHotspotOpacity')}
                      min="0.1"
                      max="1.0"
                      step="0.05"
                      value={fireHotspotOpacity}
                      onChange={(e) => onOpacityChange(parseFloat(e.target.value))}
                      className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-orange-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('fireHotspotMinRedBlueDiff')}</span>
                      <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(fireHotspotMinRedBlueDiff)}</span>
                    </div>
                    <input
                      type="range"
                      aria-label={t('fireHotspotMinRedBlueDiff')}
                      min="10"
                      max="150"
                      step="5"
                      value={fireHotspotMinRedBlueDiff}
                      onChange={(e) => onMinRedBlueDiffChange(parseFloat(e.target.value))}
                      className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-orange-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className={themedClass(isLight, 'text-slate-500', 'text-slate-400')}>{t('fireHotspotMinBrightness')}</span>
                      <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{Math.round(fireHotspotMinBrightness)}</span>
                    </div>
                    <input
                      type="range"
                      aria-label={t('fireHotspotMinBrightness')}
                      min="60"
                      max="255"
                      step="5"
                      value={fireHotspotMinBrightness}
                      onChange={(e) => onMinBrightnessChange(parseFloat(e.target.value))}
                      className={`w-full h-1 rounded-lg appearance-none cursor-pointer accent-orange-500 ${themedClass(isLight, 'bg-slate-300', 'bg-white/10')}`}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
