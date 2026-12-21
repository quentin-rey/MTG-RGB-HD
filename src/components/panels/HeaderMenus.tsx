import { useEffect, useId } from 'react';
import type * as React from 'react';
import { CircleHelp, Info, Monitor, Moon, Sun, Wrench, X } from 'lucide-react';

import { themedClass } from '../dualMapViewerShared';
import type { Language, Translator } from '../i18n';
import { type UiTheme, useModalDialog } from './modal';

type HeaderInfoButtonProps = {
  onHelpClick: () => void;
  onInfoClick: () => void;
  t: Translator;
  theme: UiTheme;
};

export function HeaderInfoButton(props: HeaderInfoButtonProps) {
  const isLight = props.theme === 'light';
  return (
    <div className="relative flex items-center gap-2">
      <button
        onClick={props.onHelpClick}
        className={`flex items-center justify-center w-9 h-9 border rounded-md transition-colors ${
          isLight
            ? 'bg-slate-100 border-slate-300 hover:bg-slate-200'
            : 'bg-[#222] border-white/10 hover:bg-[#333]'
        }`}
        title={props.t('helpTitle')}
      >
        <CircleHelp className={`w-4 h-4 ${themedClass(isLight, 'text-slate-700', 'text-slate-300')}`} />
      </button>

      <button
        onClick={props.onInfoClick}
        className={`flex items-center justify-center w-9 h-9 border rounded-md transition-colors ${
          isLight
            ? 'bg-slate-100 border-slate-300 hover:bg-slate-200'
            : 'bg-[#222] border-white/10 hover:bg-[#333]'
        }`}
        title={props.t('infoTitle')}
      >
        <Info className={`w-4 h-4 ${themedClass(isLight, 'text-slate-700', 'text-slate-300')}`} />
      </button>
    </div>
  );
}

type HeaderOverflowButtonProps = {
  onOpen: () => void;
  t: Translator;
  theme: UiTheme;
};

export function HeaderOverflowButton(props: HeaderOverflowButtonProps) {
  const { onOpen, t, theme } = props;
  const isLight = theme === 'light';
  return (
    <button
      onClick={onOpen}
      className={`sm:hidden flex items-center justify-center w-11 h-11 border rounded-md transition-colors ${
        isLight
          ? 'bg-slate-100 border-slate-300 hover:bg-slate-200'
          : 'bg-[#222] border-white/10 hover:bg-[#333]'
      }`}
      title={t('moreOptionsTooltip')}
      aria-label={t('moreOptionsTooltip')}
    >
      <Wrench className={`w-4 h-4 ${themedClass(isLight, 'text-slate-700', 'text-slate-300')}`} />
    </button>
  );
}

type HeaderOverflowMenuProps = {
  isOpen: boolean;
  language: Language;
  menuRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onHelpClick: () => void;
  onInfoClick: () => void;
  onLanguageChange: (language: Language) => void;
  onThemeModeChange: (mode: 'dark' | 'light' | 'auto') => void;
  t: Translator;
  theme: UiTheme;
  themeMode: 'dark' | 'light' | 'auto';
};

export function HeaderOverflowMenu(props: HeaderOverflowMenuProps) {
  const {
    isOpen,
    language,
    menuRef,
    onClose,
    onHelpClick,
    onInfoClick,
    onLanguageChange,
    onThemeModeChange,
    t,
    theme,
    themeMode,
  } = props;
  const isLight = theme === 'light';

  const titleId = useId();
  useModalDialog(menuRef, isOpen);
  // Shown below `sm` only: a window widened past it would hide the menu and leave the page inert.
  useEffect(() => {
    if (!isOpen) return;
    const wide = window.matchMedia('(min-width: 640px)');
    if (wide.matches) {
      onClose();
      return;
    }
    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) onClose();
    };
    wide.addEventListener('change', handleChange);
    return () => wide.removeEventListener('change', handleChange);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const segmentedButtonClass = (isActive: boolean) => `relative z-10 flex-1 flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium transition-colors ${
    isActive
      ? 'text-white'
      : themedClass(isLight, 'text-slate-700 hover:text-slate-900', 'text-slate-200 hover:text-white')
  }`;

  return (
    <div className={`sm:hidden fixed inset-0 z-[520] flex items-center justify-center p-4 backdrop-blur-sm ${
      themedClass(isLight, 'bg-slate-900/35', 'bg-black/50')
    }`}>
      <div ref={menuRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={`outline-none border rounded-xl shadow-2xl p-5 max-w-sm w-full ${
        themedClass(isLight, 'bg-white border-slate-300', 'bg-[#1a1a1a] border-white/10')
      }`}>
        <div className="flex items-center justify-between mb-4">
          <h2 id={titleId} className={`text-lg font-medium ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('moreOptionsTitle')}</h2>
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

        <div className="space-y-4">
          <div>
            <div className={`text-[11px] uppercase tracking-wide font-medium mb-1.5 ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{t('languageLabel')}</div>
            <div className={`relative grid grid-cols-2 rounded-md p-0.5 border ${
              themedClass(isLight, 'bg-slate-100 border-slate-200', 'bg-black/30 border-white/10')
            }`}>
              <span
                className="absolute top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-[5px] bg-blue-500 shadow-sm transition-all duration-200"
                style={{ left: language === 'fr' ? 2 : 'calc(50% + 0px)' }}
                aria-hidden="true"
              />
              <button type="button" onClick={() => onLanguageChange('fr')} aria-pressed={language === 'fr'} className={segmentedButtonClass(language === 'fr')}>
                {t('langFrench')}
              </button>
              <button type="button" onClick={() => onLanguageChange('en')} aria-pressed={language === 'en'} className={segmentedButtonClass(language === 'en')}>
                {t('langEnglish')}
              </button>
            </div>
          </div>

          <div>
            <div className={`text-[11px] uppercase tracking-wide font-medium mb-1.5 ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{t('themeLabel')}</div>
            <div className={`relative grid grid-cols-3 rounded-md p-0.5 border ${
              themedClass(isLight, 'bg-slate-100 border-slate-200', 'bg-black/30 border-white/10')
            }`}>
              <span
                className="absolute top-0.5 bottom-0.5 w-[calc(33.333%-2px)] rounded-[5px] bg-blue-500 shadow-sm transition-all duration-200"
                style={{
                  left: themeMode === 'dark' ? 2 : themeMode === 'light' ? 'calc(33.333% + 1px)' : 'calc(66.666% + 0px)',
                }}
                aria-hidden="true"
              />
              <button type="button" onClick={() => onThemeModeChange('dark')} aria-pressed={themeMode === 'dark'} aria-label={t('themeDark')} className={segmentedButtonClass(themeMode === 'dark')}>
                <Moon className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => onThemeModeChange('light')} aria-pressed={themeMode === 'light'} aria-label={t('themeLight')} className={segmentedButtonClass(themeMode === 'light')}>
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => onThemeModeChange('auto')} aria-pressed={themeMode === 'auto'} aria-label={t('themeAuto')} className={segmentedButtonClass(themeMode === 'auto')}>
                <Monitor className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={onHelpClick}
              className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                themedClass(isLight, 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200', 'bg-[#222] border-white/10 text-slate-200 hover:bg-[#333]')
              }`}
            >
              <CircleHelp className="w-4 h-4 shrink-0" />
              {t('helpTitle')}
            </button>
            <button
              onClick={onInfoClick}
              className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                themedClass(isLight, 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200', 'bg-[#222] border-white/10 text-slate-200 hover:bg-[#333]')
              }`}
            >
              <Info className="w-4 h-4 shrink-0" />
              {t('infoTitle')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
