import { useId } from 'react';
import type * as React from 'react';
import { X } from 'lucide-react';

import { themedClass } from '../dualMapViewerShared';
import type { Translator } from '../i18n';
import { type UiTheme, useModalDialog } from './modal';

type HelpModalProps = {
  helpRef: React.RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  onClose: () => void;
  shortcutsEnabled: boolean;
  onShortcutsEnabledChange: (value: boolean) => void;
  t: Translator;
  theme: UiTheme;
};

export function HelpModal(props: HelpModalProps) {
  const { helpRef, isOpen, onClose, shortcutsEnabled, onShortcutsEnabledChange, t, theme } = props;
  const isLight = theme === 'light';
  const titleId = useId();
  useModalDialog(helpRef, isOpen);
  if (!isOpen) return null;

  return (
    <div className={`fixed inset-0 z-[505] flex items-center justify-center p-4 backdrop-blur-sm ${
      themedClass(isLight, 'bg-slate-900/35', 'bg-black/50')
    }`}>
      <div ref={helpRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={`outline-none flex flex-col border rounded-xl shadow-2xl max-w-lg w-full max-h-[85vh] overflow-hidden ${
        themedClass(isLight, 'bg-white border-slate-300', 'bg-[#1a1a1a] border-white/10')
      }`}>
        <div className="shrink-0 flex items-center justify-between px-6 pt-6 pb-4">
          <h2 id={titleId} className={`text-lg font-medium ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('helpTitle')}</h2>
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

        <div className="ui-scrollbar overflow-y-auto flex-1 min-h-0 px-6 pb-6 space-y-3 text-sm">
          <label className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${themedClass(isLight, 'border-slate-200', 'border-white/10')}`}>
            <input
              type="checkbox"
              checked={shortcutsEnabled}
              onChange={(e) => onShortcutsEnabledChange(e.target.checked)}
              className="mt-0.5 w-5 h-5 shrink-0 rounded-sm accent-blue-500"
            />
            <span>
              <span className={`block font-medium ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{t('shortcutsEnabled')}</span>
              <span className={`block text-xs ${themedClass(isLight, 'text-slate-500', 'text-slate-400')}`}>{t('shortcutsEnabledHint')}</span>
            </span>
          </label>
          {[
            {
              title: t('helpGroupTime'),
              rows: [
                { keys: ['←', '→'], action: t('helpActionTime10') },
                { keys: ['Shift', '←', '→'], action: t('helpActionTime30') },
                { keys: ['Ctrl/Cmd', '←', '→'], action: t('helpActionTime60') },
              ],
            },
            {
              title: t('helpGroupPanels'),
              rows: [
                { keys: ['A'], action: t('helpActionAnimation') },
                { keys: ['D'], action: t('helpActionDownload') },
                { keys: ['I'], action: t('helpActionInfo') },
                { keys: ['?'], action: t('helpActionHelp') },
              ],
            },
            {
              title: t('helpGroupActions'),
              rows: [
                { keys: ['F'], action: t('helpActionFireHotspot') },
                { keys: ['L'], action: t('helpActionLatest') },
                { keys: ['R'], action: t('helpActionReset') },
                { keys: ['S'], action: t('helpActionAdjustments') },
                { keys: ['Shift', 'S'], action: t('helpActionShare') },
              ],
            },
          ].map((group) => (
            <section key={group.title} className={`rounded-lg border p-3 ${themedClass(isLight, 'border-slate-200 bg-slate-50', 'border-white/10 bg-black/20')}`}>
              <h3 className={`text-xs font-semibold uppercase tracking-wide mb-2 ${themedClass(isLight, 'text-slate-600', 'text-slate-300')}`}>{group.title}</h3>
              <div className="space-y-2">
                {group.rows.map((row) => (
                  <div key={`${group.title}-${row.action}`} className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-1.5 shrink-0">
                      {row.keys.map((keyLabel) => (
                        <span
                          key={`${row.action}-${keyLabel}`}
                          className={`inline-flex items-center justify-center min-w-[2rem] h-7 px-2 rounded-md font-mono text-[11px] border shadow-sm ${
                            isLight
                              ? 'bg-gradient-to-b from-white to-slate-100 border-slate-300 text-slate-700'
                              : 'bg-gradient-to-b from-slate-700/80 to-slate-900/90 border-white/20 text-slate-100'
                          }`}
                        >
                          {keyLabel}
                        </span>
                      ))}
                    </div>
                    <span className={`text-right ${themedClass(isLight, 'text-slate-700', 'text-slate-200')}`}>{row.action}</span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
