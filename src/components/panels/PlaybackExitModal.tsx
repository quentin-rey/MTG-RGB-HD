import { useEffect, useId, useRef } from 'react';
import { Film } from 'lucide-react';

import { themedClass } from '../dualMapViewerShared';
import type { Translator } from '../i18n';
import { type UiTheme, useModalDialog } from './modal';

/**
 * Asked when the map is panned or zoomed while an animation is running or being prepared. The
 * frames are rendered for one framing, so a move makes them describe a view that is no longer
 * there — but silently ending the animation for a stray scroll is worse than asking (issue #78).
 */
export function PlaybackExitModal(props: {
  mode: 'session' | 'preload';
  reason: 'view' | 'time';
  t: Translator;
  theme: UiTheme;
  onLeave: () => void;
  onResume: () => void;
}) {
  const { mode, reason, t, theme, onLeave, onResume } = props;
  const isLight = theme === 'light';
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalDialog(panelRef, true);
  // Escape resumes rather than leaves: it is the conventional "cancel what I just did" key, and
  // here the thing being cancelled is the gesture that would have thrown the sequence away.
  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onResume();
    };
    window.addEventListener('keydown', handleEsc, { capture: true });
    return () => window.removeEventListener('keydown', handleEsc, { capture: true });
  }, [onResume]);
  const resumeLabel = t(mode === 'preload' ? 'playbackExitRestart' : 'playbackExitResume');
  const resumeOutcome = reason === 'time'
    ? t('playbackExitTimeResumeOutcome')
    : t(mode === 'preload' ? 'playbackExitRestartOutcome' : 'playbackExitResumeOutcome');
  // During preparation nothing is laid over the map, so the move *is* visible and the wording has
  // to differ: only a running animation hides what the user just did.
  const leaveOutcome = reason === 'time'
    ? t('playbackExitTimeLeaveOutcome')
    : t(mode === 'preload' ? 'playbackExitLeavePreloadOutcome' : 'playbackExitLeaveOutcome');
  const lead = reason === 'time'
    ? t('playbackExitTimeLead')
    : t(mode === 'preload' ? 'playbackExitPreloadLead' : 'playbackExitLead');

  // Each choice is spelled out against its own button label rather than buried in a sentence:
  // the point of this dialog is that both gestures cannot win, and that has to be readable at a
  // glance rather than parsed out of a semicolon.
  const outcome = (label: string, text: string, emphasised: boolean) => (
    <li className="flex gap-2">
      <span className={`mt-[0.45rem] w-1 h-1 rounded-full shrink-0 ${
        emphasised
          ? themedClass(isLight, 'bg-slate-900', 'bg-blue-400')
          : themedClass(isLight, 'bg-slate-400', 'bg-slate-500')
      }`} />
      <span>
        <span className={`font-medium ${themedClass(isLight, 'text-slate-900', 'text-white')}`}>{label}</span>
        {' '}
        {text}
      </span>
    </li>
  );

  return (
    <div className="fixed inset-0 z-[560] flex items-center justify-center px-4 bg-black/50 backdrop-blur-sm">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`outline-none w-[min(92vw,30rem)] rounded-xl border shadow-2xl ${
          themedClass(isLight, 'bg-white border-slate-300', 'bg-[#141414] border-white/15')
        }`}
      >
        <div className="flex items-start gap-3 p-4 sm:p-5">
          <span className={`mt-0.5 shrink-0 flex items-center justify-center w-8 h-8 rounded-full ${
            themedClass(isLight, 'bg-amber-100 text-amber-700', 'bg-amber-500/15 text-amber-300')
          }`}>
            <Film className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className={`text-sm sm:text-base font-semibold leading-snug ${
              themedClass(isLight, 'text-slate-900', 'text-white')
            }`}>
              {t('playbackExitTitle')}
            </h2>
            <p className={`mt-1.5 text-xs sm:text-[13px] leading-relaxed ${
              themedClass(isLight, 'text-slate-600', 'text-slate-300')
            }`}>
              {lead}
            </p>
            <ul className={`mt-3 space-y-1.5 text-xs sm:text-[13px] leading-relaxed ${
              themedClass(isLight, 'text-slate-600', 'text-slate-300')
            }`}>
              {outcome(resumeLabel, resumeOutcome, true)}
              {outcome(t('playbackExitLeave'), leaveOutcome, false)}
            </ul>
          </div>
        </div>
        <div className={`flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-4 sm:px-5 py-3 border-t rounded-b-xl ${
          themedClass(isLight, 'bg-slate-50 border-slate-200', 'bg-white/[0.03] border-white/10')
        }`}>
          <button
            onClick={onLeave}
            className={`rounded-md border px-3 py-2 text-xs sm:text-sm transition-colors ${
              isLight
                ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
            }`}
          >
            {t('playbackExitLeave')}
          </button>
          <button
            onClick={onResume}
            autoFocus
            className={`rounded-md border px-3 py-2 text-xs sm:text-sm font-medium transition-colors ${
              isLight
                ? 'bg-slate-900 hover:bg-slate-700 border-slate-900 text-white'
                : 'bg-blue-500/80 hover:bg-blue-500 border-blue-400/60 text-white'
            }`}
          >
            {resumeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
