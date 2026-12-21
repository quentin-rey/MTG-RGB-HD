import { useId } from 'react';
import type * as React from 'react';
import { Bug, X } from 'lucide-react';

import { themedClass } from '../dualMapViewerShared';
import type { Translator } from '../i18n';
import { type UiTheme, useModalDialog } from './modal';

// lucide-react dropped brand/logo icons (including Github) in v1 — inlined here instead of
// pulling in a whole extra icon package for a single mark.
function GithubIcon(props: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={props.className} aria-hidden="true">
      <path d="M12 .5C5.73.5.5 5.73.5 12c0 5.09 3.29 9.4 7.86 10.93.58.1.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.53-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.24 2.76.12 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.7 5.41-5.27 5.69.42.36.78 1.08.78 2.18 0 1.57-.01 2.84-.01 3.23 0 .31.21.67.8.56A10.52 10.52 0 0 0 23.5 12c0-6.27-5.23-11.5-11.5-11.5Z" />
    </svg>
  );
}

type InfoModalProps = {
  infoRef: React.RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  onClose: () => void;
  t: Translator;
  theme: UiTheme;
};

export function InfoModal(props: InfoModalProps) {
  const { infoRef, isOpen, onClose, t, theme } = props;
  const isLight = theme === 'light';
  const titleId = useId();
  useModalDialog(infoRef, isOpen);
  if (!isOpen) return null;

  return (
    <div className={`fixed inset-0 z-[500] flex items-center justify-center p-4 backdrop-blur-sm ${
      themedClass(isLight, 'bg-slate-900/35', 'bg-black/50')
    }`}>
      <div ref={infoRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={`outline-none flex flex-col border rounded-xl shadow-2xl max-w-xl w-full max-h-[85vh] overflow-hidden ${
        themedClass(isLight, 'bg-white border-slate-300', 'bg-[#1a1a1a] border-white/10')
      }`}>
        <div className="shrink-0 flex items-center justify-between px-6 pt-6 pb-4">
          <h2 id={titleId} className={`text-lg font-medium ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('aboutTitle')}</h2>
          <button
            onClick={onClose}
            aria-label={t('close')}
            className={`p-1 rounded-md transition-colors ${
              themedClass(isLight, 'text-slate-500 hover:text-slate-900 hover:bg-slate-100', 'text-slate-400 hover:text-white hover:bg-white/10')
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className={`ui-scrollbar overflow-y-auto flex-1 min-h-0 px-6 space-y-4 text-sm leading-relaxed ${themedClass(isLight, 'text-slate-700', 'text-slate-300')}`}>
          <section className={`rounded-lg border p-3 ${themedClass(isLight, 'border-slate-200 bg-slate-50', 'border-white/10 bg-black/20')}`}>
            <h3 className={`text-sm font-semibold mb-2 ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('infoGoalTitle')}</h3>
            <p className="text-xs">{t('infoModalParagraph1')}</p>
            <p className="text-xs mt-1.5">{t('infoModalParagraph2')}</p>
          </section>

          {/* The `infoFeature*` strings existed in both languages but were rendered nowhere, so
              this section was invisible: features with no keyboard shortcut (auto-update, the
              freshness cue) had no in-app explanation beyond their button tooltip. */}
          <section className={`rounded-lg border p-3 ${themedClass(isLight, 'border-slate-200 bg-slate-50', 'border-white/10 bg-black/20')}`}>
            <h3 className={`text-sm font-semibold mb-2 ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('infoFeaturesTitle')}</h3>
            <ul className="text-xs space-y-1 list-disc pl-4">
              <li>{t('infoFeatureAutoUpdate')}</li>
              <li>{t('infoFeatureFreshness')}</li>
              <li>{t('infoFeatureMemory')}</li>
              <li>{t('infoFeatureShare')}</li>
              <li>{t('infoFeatureGif')}</li>
              <li>{t('infoFeatureOverlays')}</li>
              <li>{t('infoFeatureInstall')}</li>
              <li>{t('infoFeatureShortcuts')}</li>
            </ul>
          </section>

          <section className={`rounded-lg border p-3 ${themedClass(isLight, 'border-slate-200 bg-slate-50', 'border-white/10 bg-black/20')}`}>
            <h3 className={`text-sm font-semibold mb-2 ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('infoLayersTitle')}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <article className={`rounded-md border p-2 ${themedClass(isLight, 'border-slate-200 bg-white/70', 'border-white/10 bg-black/20')}`}>
                <div className={`font-semibold mb-1 ${themedClass(isLight, 'text-slate-900', 'text-slate-100')}`}>RGB True Color</div>
                <div>{t('infoLayerRgbDesc')}</div>
              </article>
              <article className={`rounded-md border p-2 ${themedClass(isLight, 'border-slate-200 bg-white/70', 'border-white/10 bg-black/20')}`}>
                <div className={`font-semibold mb-1 ${themedClass(isLight, 'text-slate-900', 'text-slate-100')}`}>VIS 0.6 um</div>
                <div>{t('infoLayerVisDesc')}</div>
              </article>
              <article className={`rounded-md border p-2 ${themedClass(isLight, 'border-slate-200 bg-white/70', 'border-white/10 bg-black/20')}`}>
                <div className={`font-semibold mb-1 ${themedClass(isLight, 'text-slate-900', 'text-slate-100')}`}>IR 10.5 um</div>
                <div>{t('infoLayerIrDesc')}</div>
              </article>
              <article className={`rounded-md border p-2 ${themedClass(isLight, 'border-slate-200 bg-white/70', 'border-white/10 bg-black/20')}`}>
                <div className={`font-semibold mb-1 ${themedClass(isLight, 'text-slate-900', 'text-slate-100')}`}>GeoColour</div>
                <div>{t('infoLayerGeocolourDesc')}</div>
              </article>
              <article className={`rounded-md border p-2 ${themedClass(isLight, 'border-slate-200 bg-white/70', 'border-white/10 bg-black/20')}`}>
                <div className={`font-semibold mb-1 ${themedClass(isLight, 'text-slate-900', 'text-slate-100')}`}>{t('layerFog')}</div>
                <div>{t('infoLayerFogDesc')}</div>
              </article>
              <article className={`rounded-md border p-2 ${themedClass(isLight, 'border-slate-200 bg-white/70', 'border-white/10 bg-black/20')}`}>
                <div className={`font-semibold mb-1 ${themedClass(isLight, 'text-slate-900', 'text-slate-100')}`}>Fire Temperature RGB</div>
                <div>{t('infoLayerFireDesc')}</div>
              </article>
              <article className={`rounded-md border p-2 ${themedClass(isLight, 'border-slate-200 bg-white/70', 'border-white/10 bg-black/20')}`}>
                <div className={`font-semibold mb-1 ${themedClass(isLight, 'text-slate-900', 'text-slate-100')}`}>{t('overlayPrecipitation')}</div>
                <div>{t('infoLayerRainDesc')}</div>
              </article>
              <article className={`rounded-md border p-2 ${themedClass(isLight, 'border-slate-200 bg-white/70', 'border-white/10 bg-black/20')}`}>
                <div className={`font-semibold mb-1 ${themedClass(isLight, 'text-slate-900', 'text-slate-100')}`}>{t('overlayLightning')}</div>
                <div>{t('infoLayerLightningDesc')}</div>
              </article>
            </div>
          </section>

          <section className={`rounded-lg border p-3 ${themedClass(isLight, 'border-slate-200 bg-slate-50', 'border-white/10 bg-black/20')}`}>
            <h3 className={`text-sm font-semibold mb-2 ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('infoHdAlgoTitle')}</h3>
            <p className="text-xs">{t('infoHdAlgoDesc')}</p>
          </section>

          <section className={`rounded-lg border p-3 ${themedClass(isLight, 'border-slate-200 bg-slate-50', 'border-white/10 bg-black/20')}`}>
            <h3 className={`text-sm font-semibold mb-2 ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('infoDataSourcesTitle')}</h3>
            <p className="text-xs">
              {t('eumetsatImagery')}{' '}
              <a href="https://www.eumetsat.int/" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">EUMETSAT / Meteosat Third Generation (MTG)</a>.
            </p>
            <div className={`pt-1 text-xs ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>
              {t('seeEumetsatReferences')}
              {' '}
              <a href="https://www.eumetsat.int/mtg" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">MTG</a>
              {' '}|{' '}
              <a href="https://www.eumetsat.int/imagery-guide" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">Imagery Guide</a>
            </div>
          </section>

          <p className="text-xs pb-6">
            <strong className={themedClass(isLight, 'text-slate-900', 'text-white')}>{t('aboutAuthor')}</strong>
          </p>
        </div>

        <div className={`shrink-0 px-6 pb-6 pt-3 border-t ${themedClass(isLight, 'border-slate-200', 'border-white/10')}`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <a
              href="https://github.com/quentin-rey/MTG-RGB-HD"
              target="_blank"
              rel="noopener noreferrer"
              className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                isLight
                  ? 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                  : 'bg-[#222] border-white/10 text-slate-200 hover:bg-[#333]'
              }`}
            >
              <GithubIcon className="w-4 h-4 shrink-0" />
              {t('githubProject')}
            </a>
            <a
              href="https://github.com/quentin-rey/MTG-RGB-HD/issues"
              target="_blank"
              rel="noopener noreferrer"
              className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                isLight
                  ? 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                  : 'bg-[#222] border-white/10 text-slate-200 hover:bg-[#333]'
              }`}
            >
              <Bug className="w-4 h-4 shrink-0" />
              {t('reportBug')}
            </a>
          </div>

          <div className="mt-3 text-center text-xs text-slate-500 font-mono">
            Version {__APP_VERSION__}
          </div>
        </div>
      </div>
    </div>
  );
}
