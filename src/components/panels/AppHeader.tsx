import { Check, Download, Loader2, Monitor, Moon, Share2, Sun } from 'lucide-react';

import { themedClass } from '../dualMapViewerShared';
import type { Language, Translator } from '../i18n';
import type { ThemeMode } from '../shareSnapshot';
import { HeaderInfoButton, HeaderOverflowButton } from './HeaderMenus';
import type { UiTheme } from './modal';

export function AppHeader(props: {
  downloadProgress: number;
  isExporting: boolean;
  justCopiedShareLink: boolean;
  language: Language;
  onExport: () => void;
  onHelpClick: () => void;
  onInfoClick: () => void;
  onLanguageChange: (language: Language) => void;
  onOverflowMenuOpen: () => void;
  onShare: () => void;
  onThemeModeChange: (mode: ThemeMode) => void;
  t: Translator;
  theme: UiTheme;
  themeMode: ThemeMode;
}) {
  const {
    downloadProgress,
    isExporting,
    justCopiedShareLink,
    language,
    onExport,
    onHelpClick,
    onInfoClick,
    onLanguageChange,
    onOverflowMenuOpen,
    onShare,
    onThemeModeChange,
    t,
    theme,
    themeMode,
  } = props;

  return (
    <header className={`min-h-16 flex flex-wrap items-center justify-between px-3 py-2 sm:px-6 border-b shadow-sm z-10 shrink-0 gap-2 sm:gap-3 ${
      themedClass(theme === 'light', 'bg-slate-50 border-slate-200', 'bg-[#111] border-white/10')
    }`}>
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <div className="w-8 h-8 rounded-full bg-slate-800 border border-white/15 flex items-center justify-center shrink-0">
          <span className="text-base leading-none" aria-hidden="true">🛰️</span>
        </div>
        <div className="flex flex-col min-w-0">
          <h1 className={`text-base sm:text-lg font-medium tracking-tight whitespace-nowrap ${
            themedClass(theme === 'light', 'text-slate-900', 'text-slate-100')
          }`}>MTG-RGB-HD</h1>
          <p className={`hidden lg:block text-xs whitespace-nowrap ${
            themedClass(theme === 'light', 'text-slate-600', 'text-slate-400')
          }`}>{t('subtitle')}</p>
        </div>
      </div>

      <div className="flex items-center justify-center sm:justify-end gap-2 sm:gap-3 relative shrink-0 flex-wrap w-full sm:w-auto">
        <div className="hidden sm:flex items-center gap-2 sm:gap-3">
        <div className={`flex items-center gap-1 rounded-lg p-1 border ${
          themedClass(theme === 'light', 'bg-white border-slate-200', 'bg-[#1b1b1b] border-white/10')
        }`}>
          <div className={`relative grid grid-cols-2 rounded-md p-0.5 border ${
            themedClass(theme === 'light', 'bg-slate-100 border-slate-200', 'bg-black/30 border-white/10')
          }`}>
            <span
              className="absolute top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-[5px] bg-blue-500 shadow-sm transition-all duration-200"
              style={{ left: language === 'fr' ? 2 : 'calc(50% + 0px)' }}
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={() => onLanguageChange('fr')}
              aria-pressed={language === 'fr'}
              title={t('langFrench')}
              className={`relative z-10 rounded px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-medium transition-colors ${
                language === 'fr'
                  ? 'text-white'
                  : theme === 'light'
                    ? 'text-slate-700 hover:text-slate-900'
                    : 'text-slate-200 hover:text-white'
              }`}
            >
              FR
            </button>
            <button
              type="button"
              onClick={() => onLanguageChange('en')}
              aria-pressed={language === 'en'}
              title={t('langEnglish')}
              className={`relative z-10 rounded px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-medium transition-colors ${
                language === 'en'
                  ? 'text-white'
                  : theme === 'light'
                    ? 'text-slate-700 hover:text-slate-900'
                    : 'text-slate-200 hover:text-white'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        <div className={`flex items-center gap-1 rounded-lg p-1 border ${
          themedClass(theme === 'light', 'bg-white border-slate-200', 'bg-[#1b1b1b] border-white/10')
        }`}>
          <div className={`relative grid grid-cols-3 rounded-md p-0.5 border ${
            themedClass(theme === 'light', 'bg-slate-100 border-slate-200', 'bg-black/30 border-white/10')
          }`}>
            <span
              className="absolute top-0.5 bottom-0.5 w-[calc(33.333%-2px)] rounded-[5px] bg-blue-500 shadow-sm transition-all duration-200"
              style={{
                left: themeMode === 'dark' ? 2 : themeMode === 'light' ? 'calc(33.333% + 1px)' : 'calc(66.666% + 0px)',
              }}
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={() => onThemeModeChange('dark')}
              aria-pressed={themeMode === 'dark'}
              aria-label={t('themeDark')}
              title={t('themeDark')}
              className={`relative z-10 rounded p-1 sm:px-2 sm:py-1 text-[11px] font-medium transition-colors ${
                themeMode === 'dark'
                  ? 'text-white'
                  : theme === 'light'
                    ? 'text-slate-700 hover:text-slate-900'
                    : 'text-slate-200 hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onThemeModeChange('light')}
              aria-pressed={themeMode === 'light'}
              aria-label={t('themeLight')}
              title={t('themeLight')}
              className={`relative z-10 rounded p-1 sm:px-2 sm:py-1 text-[11px] font-medium transition-colors ${
                themeMode === 'light'
                  ? 'text-white'
                  : theme === 'light'
                    ? 'text-slate-700 hover:text-slate-900'
                    : 'text-slate-200 hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onThemeModeChange('auto')}
              aria-pressed={themeMode === 'auto'}
              aria-label={t('themeAuto')}
              title={t('themeAuto')}
              className={`relative z-10 rounded p-1 sm:px-2 sm:py-1 text-[11px] font-medium transition-colors ${
                themeMode === 'auto'
                  ? 'text-white'
                  : theme === 'light'
                    ? 'text-slate-700 hover:text-slate-900'
                    : 'text-slate-200 hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <HeaderInfoButton onHelpClick={onHelpClick} onInfoClick={onInfoClick} t={t} theme={theme} />
        </div>

        <HeaderOverflowButton onOpen={onOverflowMenuOpen} t={t} theme={theme} />

        <button
          onClick={onShare}
          className={`flex items-center justify-center gap-2 w-11 h-11 sm:w-auto sm:h-auto sm:px-4 sm:py-2 rounded-md font-medium text-sm transition-colors shrink-0 ${
            justCopiedShareLink
              ? theme === 'light'
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
              : theme === 'light'
                ? 'bg-slate-100 text-slate-900 hover:bg-slate-200 border border-slate-300'
                : 'bg-[#222] text-white hover:bg-[#333] border border-white/10'
          }`}
          title={t('shareView')}
        >
          {justCopiedShareLink ? <Check className="w-4 h-4 shrink-0" /> : <Share2 className="w-4 h-4 shrink-0" />}
          <span className="hidden sm:inline">{justCopiedShareLink ? t('shareCopiedShort') : t('shareView')}</span>
        </button>

        <button
          onClick={onExport}
          disabled={isExporting}
          // The text below is hidden on phones, which left the button without a name there.
          aria-label={isExporting ? `${t('generating')} ${downloadProgress}%` : t('export')}
          className={`flex items-center justify-center gap-2 w-11 h-11 sm:w-auto sm:h-auto sm:px-4 sm:py-2 rounded-md font-medium text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0 ${
            theme === 'light'
              ? 'bg-slate-900 text-white hover:bg-slate-700'
              : 'bg-white text-black hover:bg-slate-200'
          }`}
        >
          {isExporting ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Download className="w-4 h-4 shrink-0" />}
          <span className="hidden sm:inline">
            {isExporting ? `${t('generating')} ${downloadProgress}%` : t('export')}
          </span>
        </button>
      </div>
    </header>
  );
}
