import { useId } from 'react';
import type * as React from 'react';
import { Moon, X } from 'lucide-react';

import {
  getExportFileBaseName,
  getExportLabel,
  getExportKindLayers,
  getNightFallbackBase,
  themedClass,
  type ExportKind,
} from '../dualMapViewerShared';
import type { StillImageFormat } from '../dualMapExport';
import type { Translator } from '../i18n';
import { type UiTheme, useModalDialog } from './modal';

type ExportKindGridProps = {
  availableExportKinds: ExportKind[];
  hdEnhanceEnabled: boolean;
  isDisabled: boolean;
  isLight: boolean;
  isPreviewLoading: boolean;
  previewImages: Partial<Record<ExportKind, string>>;
  selectedKinds: ExportKind[];
  onSelect: (kind: ExportKind, checked: boolean) => void;
  t: Translator;
};

/** One tile per exportable kind, with its real preview render and a checkbox. */
function ExportKindGrid(props: ExportKindGridProps) {
  const { availableExportKinds, hdEnhanceEnabled, isDisabled, isLight, isPreviewLoading, previewImages, selectedKinds, onSelect, t } = props;

  return (
    <div className="grid grid-cols-2 gap-3">
      {availableExportKinds.map((kind) => {
        const isComposite = kind === 'hd' || kind === 'sandwich' || kind === 'hybrid';
        const isSelected = selectedKinds.includes(kind);
        const label = getExportLabel(kind, {
          vis: t('exportLabelVis'),
          rgb: t('exportLabelRgb'),
          ir: t('exportLabelIr'),
          hd: hdEnhanceEnabled ? t('exportLabelHd') : t('exportLabelRgbVis'),
          hybrid: t('exportLabelHybrid'),
          sandwich: t('exportLabelSandwich'),
          fog: t('exportLabelFog'),
        });
        const previewUrl = previewImages[kind];
        return (
          <label
            key={kind}
            className={`relative block h-24 rounded-lg border overflow-hidden transition-colors ${isDisabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${
              isSelected ? 'border-blue-400' : themedClass(isLight, 'border-slate-300', 'border-white/15')
            }`}
          >
            <div className={`absolute inset-0 ${themedClass(isLight, 'bg-slate-200', 'bg-black/40')}`}>
              {previewUrl && (
                <img src={previewUrl} alt={label} className="w-full h-full object-cover" />
              )}
              {!previewUrl && isPreviewLoading && (
                <div className={`w-full h-full animate-pulse ${themedClass(isLight, 'bg-slate-300', 'bg-white/5')}`} />
              )}
            </div>
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />

            <input
              type="checkbox"
              checked={isSelected}
              disabled={isDisabled}
              onChange={(e) => onSelect(kind, e.target.checked)}
              className="absolute top-2 right-2 w-5 h-5 rounded accent-blue-500 disabled:cursor-not-allowed"
            />
            <span className="absolute top-2 left-2 text-[10px] px-2 py-0.5 rounded-full border border-white/25 text-white bg-black/35 backdrop-blur-sm">
              {isComposite ? t('downloadCompositeBadge') : t('downloadSimpleBadge')}
            </span>

            <div className="absolute bottom-0 left-0 right-0 px-3 py-2">
              <span className="text-sm font-semibold text-white drop-shadow-sm">{label}</span>
            </div>
          </label>
        );
      })}
    </div>
  );
}

type ExportModalProps = {
  availableExportKinds: ExportKind[];
  currentTime: string;
  exportModalRef: React.RefObject<HTMLDivElement | null>;
  fireHotspotEnabled: boolean;
  hdEnhanceEnabled: boolean;
  /** The sun is down over the map, so every RGB/VIS kind comes out as its night stand-in. */
  isNightFallbackActive: boolean;
  /** Fog is selected but GeoColour is drawn: the fog file is rendered in GeoColour too. */
  isFogStandInActive: boolean;
  isOpen: boolean;
  isPreviewLoading: boolean;
  onClose: () => void;
  previewImages: Partial<Record<ExportKind, string>>;
  t: Translator;
  theme: UiTheme;
  downloadProgress: number;
  exportFormat: StillImageFormat;
  exportResolution: 1920 | 2560 | 4096;
  exportResolutionText: string;
  isExporting: boolean;
  onConfirmImage: () => void;
  onExportFormatChange: (format: StillImageFormat) => void;
  onExportResolutionChange: (value: 1920 | 2560 | 4096) => void;
  onToggleImageKind: (kind: ExportKind, checked: boolean) => void;
  selectedExports: Record<ExportKind, boolean>;
  selectedExportKinds: ExportKind[];
};

export function ExportModal(props: ExportModalProps) {
  const {
    availableExportKinds,
    currentTime,
    downloadProgress,
    exportFormat,
    exportModalRef,
    exportResolution,
    exportResolutionText,
    fireHotspotEnabled,
    hdEnhanceEnabled,
    isExporting,
    isNightFallbackActive,
    isFogStandInActive,
    isOpen,
    isPreviewLoading,
    onClose,
    onConfirmImage,
    onExportFormatChange,
    onExportResolutionChange,
    onToggleImageKind,
    previewImages,
    selectedExportKinds,
    t,
    theme,
  } = props;
  const isLight = theme === 'light';
  const titleId = useId();
  useModalDialog(exportModalRef, isOpen);
  if (!isOpen) return null;

  // Image-only since issue #78: GIF and WebM are produced from the animation panel, where the
  // sequence can be watched before it is downloaded.
  const fileExtension = exportFormat === 'jpeg' ? 'jpg' : 'png';
  const safeZipSuffix = currentTime.replace('T', '_').replace(/:/g, '-');
  const isSingleFile = selectedExportKinds.length === 1;
  const canConfirm = selectedExportKinds.length > 0;
  // Which stand-ins the ticked files will carry tonight: GeoColour, raw IR, or both in a pack.
  const nightFallbacks = new Set(isNightFallbackActive
    ? selectedExportKinds.map((kind) => getNightFallbackBase(getExportKindLayers(kind))).filter((base) => base !== null)
    : []);
  const nightHintKey = isFogStandInActive && selectedExportKinds.includes('fog')
    ? 'downloadFogStandInHint'
    : nightFallbacks.size === 0
    ? null
    : nightFallbacks.size > 1
      ? 'downloadNightFallbackHintMixed'
      : nightFallbacks.has('geocolour')
        ? 'downloadNightFallbackHintGeocolour'
        : 'downloadNightFallbackHint';

  return (
    <div className={`fixed inset-0 z-[510] flex items-center justify-center p-4 backdrop-blur-sm ${
      themedClass(isLight, 'bg-slate-900/35', 'bg-black/55')
    }`}>
      <div ref={exportModalRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={`outline-none flex flex-col border rounded-xl shadow-2xl max-w-lg w-full max-h-[85vh] overflow-hidden ${
        themedClass(isLight, 'bg-white border-slate-300', 'bg-[#1a1a1a] border-white/10')
      }`}>
        <div className="shrink-0 flex items-center justify-between px-6 pt-6 pb-4">
          <h2 id={titleId} className={`text-lg font-medium ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('exportModalTitle')}</h2>
          <button
            onClick={onClose}
            className={`p-1 rounded-md transition-colors ${
              themedClass(isLight, 'text-slate-500 hover:text-slate-900 hover:bg-slate-100', 'text-slate-400 hover:text-white hover:bg-white/10')
            }`}
            aria-label={t('close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="ui-scrollbar overflow-y-auto flex-1 min-h-0 px-6 pb-4">
        <p className={`text-sm mb-4 ${themedClass(isLight, 'text-slate-700', 'text-slate-300')}`}>
          {t('downloadModalDescription')}
        </p>

        {fireHotspotEnabled && (
          <div className={`mb-4 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
            themedClass(isLight, 'border-orange-300 bg-orange-50 text-orange-800', 'border-orange-400/30 bg-orange-500/10 text-orange-200')
          }`}>
            <span className="text-sm leading-none shrink-0" aria-hidden="true">🔥</span>
            <span>{t('downloadFireHotspotHint')}</span>
          </div>
        )}

        {nightHintKey && (
          <div className={`mb-4 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
            themedClass(isLight, 'border-blue-300 bg-blue-50 text-blue-800', 'border-blue-400/30 bg-blue-500/10 text-blue-200')
          }`}>
            <Moon className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" />
            <span>{t(nightHintKey)}</span>
          </div>
        )}

          <>
            <div className={`mb-3 text-xs ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>
              {t('downloadSelectedCount')}: <span className={`font-mono ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{selectedExportKinds.length}</span>
            </div>

            <ExportKindGrid
              availableExportKinds={availableExportKinds}
              hdEnhanceEnabled={hdEnhanceEnabled}
              isDisabled={isExporting}
              isLight={isLight}
              isPreviewLoading={isPreviewLoading}
              previewImages={previewImages}
              selectedKinds={selectedExportKinds}
              onSelect={onToggleImageKind}
              t={t}
            />

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="export-format" className={`block text-xs font-medium mb-1 ${themedClass(isLight, 'text-slate-600', 'text-slate-300')}`}>{t('downloadFormatLabel')}</label>
                <select
                  id="export-format"
                  value={exportFormat}
                  disabled={isExporting}
                  onChange={(event) => onExportFormatChange(event.target.value as 'png' | 'jpeg')}
                  className={`w-full border rounded-md px-3 py-2 text-sm outline-none focus:border-blue-500 disabled:opacity-50 ${
                    themedClass(isLight, 'bg-slate-100 border-slate-300 text-slate-900', 'bg-[#222] border-white/10 text-white')
                  }`}
                >
                  <option value="png">{t('downloadFormatPng')}</option>
                  <option value="jpeg">{t('downloadFormatJpeg')}</option>
                </select>
              </div>
              <div>
                <label htmlFor="export-resolution" className={`block text-xs font-medium mb-1 ${themedClass(isLight, 'text-slate-600', 'text-slate-300')}`}>{t('downloadResolutionLabel')}</label>
                <select
                  id="export-resolution"
                  value={exportResolution}
                  disabled={isExporting}
                  onChange={(event) => onExportResolutionChange(parseInt(event.target.value, 10) as 1920 | 2560 | 4096)}
                  className={`w-full border rounded-md px-3 py-2 text-sm outline-none focus:border-blue-500 disabled:opacity-50 ${
                    themedClass(isLight, 'bg-slate-100 border-slate-300 text-slate-900', 'bg-[#222] border-white/10 text-white')
                  }`}
                >
                  <option value={1920}>{t('downloadResolution1920')}</option>
                  <option value={2560}>{t('downloadResolution2560')}</option>
                  <option value={4096}>{t('downloadResolution4096')}</option>
                </select>
              </div>
            </div>

            {selectedExportKinds.length > 0 && (
              <div className={`mt-4 rounded-lg border p-3 text-xs ${themedClass(isLight, 'border-slate-200 bg-slate-50 text-slate-700', 'border-white/10 bg-black/20 text-slate-300')}`}>
                <div className={`font-medium mb-1 ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>
                  {isSingleFile ? t('downloadFilePreview') : t('downloadZipPreview')}
                </div>
                {isSingleFile && selectedExportKinds[0] ? (
                  <div className="font-mono break-all">
                    {getExportFileBaseName(selectedExportKinds[0], hdEnhanceEnabled)}_{exportResolutionText}_{safeZipSuffix}.{fileExtension}
                  </div>
                ) : (
                  <div className="font-mono break-all">MTG_SATELLITE_PACK_{exportResolutionText}_{safeZipSuffix}.zip</div>
                )}
                <div className={`mt-2 ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{t('downloadZipHint')}</div>
              </div>
            )}
          </>

          <div className="flex items-center justify-end gap-2">
            <button
              onClick={onClose}
              disabled={isExporting}
              className={`px-3 py-2 text-sm rounded-md border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                isLight
                  ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'border-white/10 text-slate-200 hover:bg-white/10'
              }`}
            >
              {t('cancel')}
            </button>
            <button
              onClick={onConfirmImage}
              disabled={!canConfirm || isExporting}
              className={`px-3 py-2 text-sm rounded-md disabled:opacity-40 disabled:cursor-not-allowed transition-colors ${
                isLight
                  ? 'bg-slate-900 text-white hover:bg-slate-700'
                  : 'bg-white text-black hover:bg-slate-200'
              }`}
            >
              {isExporting
                ? `${t('generating')} ${downloadProgress}%`
                : t('downloadSelection')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
