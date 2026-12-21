import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Clock, Download, Film, History, Loader2, Pause, Play, RefreshCw, Square, Wrench } from 'lucide-react';

import { ARCHIVE_START_DATE, themedClass } from '../dualMapViewerShared';
import type { AnimationPreset } from '../shareSnapshot';
import type { Translator } from '../i18n';
import type { UiTheme } from './modal';

/** Final-frame pauses a GIF can end on, in ms. */
const GIF_FINAL_PAUSE_CHOICES = [100, 500, 1000, 2000] as const;

type TimeDockProps = {
  autoUpdateEnabled: boolean;
  currentTime: string;
  isAtLatest: boolean;
  isBackgroundRefreshing: boolean;
  isPlaying: boolean;
  isSyncingLatest: boolean;
  latestAvailableDatePart: string;
  latestAvailableTime: string;
  playbackCustomDate: string;
  playbackCustomDayMaxStep: number;
  playbackCustomEndStep: number;
  playbackCustomStartStep: number;
  playbackFps: number;
  playbackFpsMax: number;
  playbackFpsMin: number;
  isAnimationPanelOpen: boolean;
  isPlaybackStale: boolean;
  gifColorCount: 64 | 128 | 256;
  gifDitherLevel: 'none' | 'low' | 'medium' | 'high';
  gifFinalPauseMs: number;
  gifPaletteMode: 'per-frame' | 'global';
  webmQuality: number;
  playbackFramePreview: { count: number; start: string; end: string } | null;
  playbackFrames: string[];
  playbackIndex: number;
  playbackPreload: { done: number; total: number } | null;
  playbackBoomerang: boolean;
  playbackSkippedCount: number;
  playbackDownloadFormat: 'gif' | 'webm' | null;
  playbackDownloadProgress: number;
  playbackPreset: AnimationPreset;
  playbackQuality: number;
  playbackQualityChoices: readonly number[];
  t: Translator;
  theme: UiTheme;
  onAutoUpdateToggle: () => void;
  onLatest: () => void;
  onPlaybackCustomDateChange: (date: string) => void;
  onPlaybackCustomEndStepChange: (step: number) => void;
  onPlaybackCustomStartStepChange: (step: number) => void;
  onPlaybackFpsChange: (fps: number) => void;
  onPlaybackBoomerangToggle: () => void;
  onAnimationPanelToggle: () => void;
  onPlaybackRelaunch: () => void;
  onGifColorCountChange: (value: 64 | 128 | 256) => void;
  onGifDitherLevelChange: (value: 'none' | 'low' | 'medium' | 'high') => void;
  onGifFinalPauseChange: (value: number) => void;
  onGifPaletteModeChange: (value: 'per-frame' | 'global') => void;
  onWebmQualityChange: (value: number) => void;
  onPlaybackDownload: (format: 'gif' | 'webm') => void;
  onPlaybackPresetChange: (preset: AnimationPreset) => void;
  onPlaybackQualityChange: (quality: number) => void;
  onPlaybackSeek: (index: number) => void;
  onPlaybackStop: () => void;
  onPlaybackToggle: () => void;
  onTimeChange: (newTime: string) => void;
};

/**
 * Date input bounded to the archive. Typing a year goes through 0002, 0020 and 0202: those are kept
 * as a local draft instead of being committed, which would load an empty map at each keystroke, and
 * dropped if the field is left there.
 */
function DateField(props: {
  className: string;
  label: string;
  max: string;
  onCommit: (date: string) => void;
  value: string;
}) {
  const { className, label, max, onCommit, value } = props;
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input
      type="date"
      min={ARCHIVE_START_DATE}
      max={max}
      value={draft ?? value}
      onChange={(event) => {
        const next = event.target.value;
        if (next >= ARCHIVE_START_DATE && next <= max) {
          setDraft(null);
          onCommit(next);
        } else if (next) {
          setDraft(next);
        }
      }}
      onBlur={() => setDraft(null)}
      aria-label={label}
      className={className}
    />
  );
}

/** Compact "2 h 30" / "40 min" gap between the viewed time and the latest available one. Both are
 *  `YYYY-MM-DDTHH:MM` UTC strings, hence the explicit 'Z'. */
function formatTimeBehind(currentTime: string, latestAvailableTime: string, daysUnit: string): string | null {
  const current = new Date(`${currentTime}Z`).getTime();
  const latest = new Date(`${latestAvailableTime}Z`).getTime();
  if (Number.isNaN(current) || Number.isNaN(latest)) return null;

  const minutesBehind = Math.round((latest - current) / 60000);
  if (minutesBehind < 10) return null;
  if (minutesBehind < 60) return `${minutesBehind} min`;

  const hours = Math.floor(minutesBehind / 60);
  const minutes = minutesBehind % 60;
  if (hours < 24) return minutes === 0 ? `${hours} h` : `${hours} h ${String(minutes).padStart(2, '0')}`;
  return `${Math.floor(hours / 24)} ${daysUnit}`;
}

export function TimeDock(props: TimeDockProps) {
  const {
    autoUpdateEnabled,
    currentTime,
    isAtLatest,
    isBackgroundRefreshing,
    isPlaying,
    isSyncingLatest,
    latestAvailableDatePart,
    latestAvailableTime,
    playbackCustomDate,
    playbackCustomDayMaxStep,
    playbackCustomEndStep,
    playbackCustomStartStep,
    playbackFps,
    playbackFpsMax,
    playbackFpsMin,
    isAnimationPanelOpen,
    isPlaybackStale,
    gifColorCount,
    gifDitherLevel,
    gifFinalPauseMs,
    gifPaletteMode,
    webmQuality,
    playbackFramePreview,
    playbackFrames,
    playbackIndex,
    playbackPreload,
    playbackBoomerang,
    playbackSkippedCount,
    playbackDownloadFormat,
    playbackDownloadProgress,
    playbackPreset,
    playbackQuality,
    playbackQualityChoices,
    onAutoUpdateToggle,
    onLatest,
    onPlaybackCustomDateChange,
    onPlaybackCustomEndStepChange,
    onPlaybackCustomStartStepChange,
    onPlaybackFpsChange,
    onPlaybackBoomerangToggle,
    onAnimationPanelToggle,
    onPlaybackRelaunch,
    onGifColorCountChange,
    onGifDitherLevelChange,
    onGifFinalPauseChange,
    onGifPaletteModeChange,
    onWebmQualityChange,
    onPlaybackDownload,
    onPlaybackPresetChange,
    onPlaybackQualityChange,
    onPlaybackSeek,
    onPlaybackStop,
    onPlaybackToggle,
    onTimeChange,
    t,
    theme,
  } = props;
  const hasPlaybackSession = playbackFrames.length > 0;
  // Collapsed by default: these change what the *file* looks like, not what plays, and the dock
  // is already dense on a phone. They live here rather than in the export modal because since
  // issue #78 that modal produces stills only.
  const [areFileSettingsOpen, setAreFileSettingsOpen] = useState(false);
  // Owned by DualMapViewer since the `A` shortcut has to reach it too; the panel stays
  // collapsible while a sequence runs, because folding it away is a legitimate way to watch the
  // map without the controls in front of it.
  const showAnimationPanel = isAnimationPanelOpen;
  const playbackRangeLabel = hasPlaybackSession
    ? `${playbackFrames[0].slice(11)} → ${playbackFrames[playbackFrames.length - 1].slice(11)}`
    : null;
  const isLight = theme === 'light';
  const playbackSpeedControls = (
    <>
      {t('playbackSpeed')}
      <input
        type="range"
        min={playbackFpsMin}
        max={playbackFpsMax}
        step={1}
        value={playbackFps}
        onChange={(e) => onPlaybackFpsChange(Number(e.target.value))}
        aria-label={`${t('playbackSpeed')} (${t('playbackSpeedUnit')})`}
        className={`w-20 sm:w-24 h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-500 ${
          themedClass(isLight, 'bg-slate-200', 'bg-white/10')
        }`}
      />
      <span className="font-mono tabular-nums w-[3.5rem] shrink-0">{playbackFps} {t('playbackSpeedUnit')}</span>
      <button
        onClick={onPlaybackBoomerangToggle}
        title={t('playbackBoomerangHint')}
        aria-label={t('playbackBoomerang')}
        aria-pressed={playbackBoomerang}
        className={`inline-flex items-center gap-1 border rounded px-1.5 py-0.5 transition-colors ${
          playbackBoomerang
            ? isLight ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white/20 border-white/30 text-white'
            : isLight ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700' : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
        }`}
      >
        <ArrowLeftRight className="w-3 h-3 shrink-0" />
      </button>
    </>
  );

  const stepToLabel = (step: number) => {
    const total = Math.max(0, Math.min(143, Math.round(step))) * 10;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  };
  const [isMobileActionsExpanded, setIsMobileActionsExpanded] = useState(false);
  const [datePart, timePart] = currentTime.split('T');
  const [hourPart, minutePart] = timePart.split(':');
  const totalMinutes = Number(hourPart) * 60 + Number(minutePart);
  const timeBehindLabel = formatTimeBehind(currentTime, latestAvailableTime, t('daysUnit'));

  /**
   * While the time slider is being dragged, the position is held here instead of being pushed
   * upward. Every ten-minute step used to commit immediately, so dragging across six hours fired
   * thirty-six time changes — each one a full WMS grid prewarm for a frame the user was only
   * passing through. The handle still tracks the finger and the read-out still follows it; only
   * the loading waits for the release.
   *
   * Keyboard and track-clicks are unaffected: they never open a drag, so they commit at once.
   */
  const [scrubMinutes, setScrubMinutes] = useState<number | null>(null);

  const updateTimeFromTotalMinutes = (nextTotalMinutes: number) => {
    // Minutes counted from midnight of the viewed day, and free to leave it: stepping back from
    // 00:00 lands on 23:50 the day before.
    const normalized = Math.round(nextTotalMinutes / 10) * 10;
    onTimeChange(new Date(Date.parse(`${datePart}T00:00Z`) + normalized * 60000).toISOString().slice(0, 16));
  };

  // The pending value lives in a ref as well as in state: `pointerup` and `lostpointercapture`
  // both fire at the end of a drag, and reading the state would let the second one commit again
  // before React has flushed the first — which during playback means raising the exit dialog
  // twice for one gesture.
  const scrubRef = useRef<number | null>(null);

  const beginScrub = () => {
    scrubRef.current = totalMinutes;
    setScrubMinutes(totalMinutes);
  };

  const moveScrub = (value: number) => {
    scrubRef.current = value;
    setScrubMinutes(value);
  };

  const commitScrub = () => {
    const target = scrubRef.current;
    if (target === null) return;
    scrubRef.current = null;
    setScrubMinutes(null);
    if (target !== totalMinutes) updateTimeFromTotalMinutes(target);
  };

  // What the dock should read out: the position under the finger while dragging, the real current
  // time otherwise.
  const displayedMinutes = scrubMinutes ?? totalMinutes;
  const displayedHour = String(Math.floor(displayedMinutes / 60)).padStart(2, '0');
  const displayedMinute = String(displayedMinutes % 60).padStart(2, '0');

  // Same reason as DualMapViewer's shortcut listener: read the action at keypress time rather than
  // capturing it. Depending on the derived `totalMinutes` alone was what let the first arrow press
  // during an animation slip past the exit confirmation, since that value is frozen while a
  // sequence plays and the effect therefore never re-subscribed with a current callback.
  const stepTimeRef = useRef(updateTimeFromTotalMinutes);
  const totalMinutesRef = useRef(totalMinutes);
  useEffect(() => {
    stepTimeRef.current = updateTimeFromTotalMinutes;
    totalMinutesRef.current = totalMinutes;
  });

  useEffect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      // Alt+Left/Right is the browser's back/forward.
      if (event.altKey) return;

      const target = event.target as HTMLElement | null;
      const targetTag = target?.tagName?.toLowerCase() ?? '';
      const isEditable = target?.isContentEditable
        || targetTag === 'input'
        || targetTag === 'textarea'
        || targetTag === 'select';
      if (isEditable) return;
      // Nothing moves behind a modal window (A11Y-04).
      if (document.querySelector('[aria-modal="true"]')) return;
      // The map focused from the keyboard pans with every arrow, as Leaflet does: left and right
      // used to change the time there while up and down moved the map (A11Y-12).
      if (target?.classList?.contains('leaflet-container')) return;

      const baseStep = event.shiftKey ? 30 : event.ctrlKey || event.metaKey ? 60 : 10;
      const delta = event.key === 'ArrowLeft' ? -baseStep : baseStep;
      event.preventDefault();
      event.stopPropagation();
      stepTimeRef.current(totalMinutesRef.current + delta);
    };

    // Capture phase ensures map keyboard handlers (Leaflet) do not consume arrows first.
    window.addEventListener('keydown', handleKeydown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeydown, { capture: true });
  }, []);

  // Below `sm` the dock is nearly as wide as the screen: it stands clear of the attribution
  // (© EUMETSAT, 17 px high in the bottom-right corner) instead of covering its top (UX-09).
  return (
    <div data-testid="time-dock" className="absolute left-1/2 bottom-5 sm:bottom-3 -translate-x-1/2 z-[420] w-[min(96vw,48rem)] pointer-events-auto">
      <div className={`backdrop-blur-md border rounded-xl shadow-2xl px-2.5 py-2 sm:px-4 sm:py-3 ${
        themedClass(isLight, 'bg-white/95 border-slate-300/80', 'bg-black/65 border-white/15')
      }`}>
        <div className={`flex items-center justify-between gap-2 text-[10px] sm:text-[11px] mb-1.5 sm:mb-2 ${
          themedClass(isLight, 'text-slate-700', 'text-slate-300')
        }`}>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Clock className="w-3.5 h-3.5 text-blue-300" />
            {t('utcTime')}
            {isBackgroundRefreshing && (
              <Loader2 className="w-3 h-3 animate-spin shrink-0 text-blue-300" aria-label={t('autoUpdateRefreshing')} />
            )}
          </span>
          <span className="inline-flex items-center gap-2 min-w-0">
            {/* Issue #52: the app deliberately restores the time you left on, which is easy to
                forget about — this is the cue that you are not on live imagery, and a shortcut
                back. Only shown once genuinely behind (>= one 10-min slot), so it can't flicker
                on the boundary. */}
            {!isAtLatest && timeBehindLabel && !hasPlaybackSession && (
              <button
                onClick={onLatest}
                disabled={isSyncingLatest}
                title={t('notLatestHint')}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium transition-colors disabled:cursor-wait ${
                  isLight
                    ? 'bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900'
                    : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/50 text-amber-200'
                }`}
              >
                <History className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">{t('notLatestBadge')} · </span>
                <span className="font-mono">−{timeBehindLabel}</span>
              </button>
            )}
            {/* While a sequence is on screen the headline time is the frame being shown, not the
                map's own time — which stays where the animation was opened from. */}
            <span className={`font-mono ${
              hasPlaybackSession
                ? themedClass(isLight, 'text-blue-700', 'text-blue-300')
                : themedClass(isLight, 'text-slate-900', 'text-white')
            }`}>
              {hasPlaybackSession
                ? playbackFrames[Math.min(playbackIndex, playbackFrames.length - 1)].replace('T', ' ')
                : `${datePart} ${displayedHour}:${displayedMinute}`}
            </span>
          </span>
        </div>

        {/* Animation panel (issue #78). Collapsed by default so the dock keeps its usual height,
            and never a modal: an animation is something you watch, so covering the map would
            defeat it — the same reason AdjustmentsPanel is an anchored dropdown. */}
        {showAnimationPanel && (
          <div className={`mb-2 rounded-lg border px-2.5 py-2 space-y-2 ${
            themedClass(isLight, 'bg-slate-50 border-slate-300', 'bg-white/5 border-white/10')
          }`}>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
              <span className={`text-[9px] sm:text-[10px] uppercase tracking-wide shrink-0 ${
                themedClass(isLight, 'text-slate-500', 'text-slate-400')
              }`}>
                {t('playbackRangeSetting')}
              </span>
              <div className="grid grid-cols-4 gap-1 sm:flex sm:gap-1 flex-1 min-w-0">
                {([['3h', 'animationLast3h'], ['6h', 'animationLast6h'], ['12h', 'animationLast12h'], ['custom', 'playbackRangeCustomShort']] as const).map(([value, key]) => (
                  <button
                    key={value}
                    onClick={() => onPlaybackPresetChange(value)}
                    className={`border rounded-md px-1.5 py-1 text-[10px] sm:text-[11px] truncate transition-colors ${
                      playbackPreset === value
                        ? isLight
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white/20 border-white/30 text-white'
                        : isLight
                          ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                          : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
                    }`}
                    title={t(key)}
                  >
                    {value === 'custom' ? t('playbackRangeCustomShort') : value}
                  </button>
                ))}
              </div>
              <span className={`hidden sm:inline-flex items-center gap-1.5 shrink-0 text-[10px] ${
                themedClass(isLight, 'text-slate-600', 'text-slate-400')
              }`}>
                {playbackSpeedControls}
              </span>
            </div>

            {playbackPreset === 'custom' && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
                <DateField
                  max={latestAvailableDatePart}
                  value={playbackCustomDate}
                  onCommit={onPlaybackCustomDateChange}
                  label={t('animationDate')}
                  className={`sm:w-[9.5rem] w-full border rounded-md px-2 py-1 text-[11px] outline-none focus:border-blue-500 cursor-pointer ${
                    isLight
                      ? 'bg-white border-slate-300 text-slate-900'
                      : 'bg-[#222] border-white/10 text-white [&::-webkit-calendar-picker-indicator]:filter [&::-webkit-calendar-picker-indicator]:invert'
                  }`}
                />
                <div className="flex-1 min-w-0 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1">
                  <span className={`font-mono text-[10px] ${themedClass(isLight, 'text-slate-600', 'text-slate-400')}`}>
                    {stepToLabel(playbackCustomStartStep)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, playbackCustomDayMaxStep)}
                    step={1}
                    value={playbackCustomStartStep}
                    onChange={(e) => onPlaybackCustomStartStepChange(Number(e.target.value))}
                    aria-label={t('animationStart')}
                    className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-500 ${
                      themedClass(isLight, 'bg-slate-200', 'bg-white/10')
                    }`}
                  />
                  <span className={`font-mono text-[10px] ${themedClass(isLight, 'text-slate-600', 'text-slate-400')}`}>
                    {stepToLabel(playbackCustomEndStep)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, playbackCustomDayMaxStep)}
                    step={1}
                    value={playbackCustomEndStep}
                    onChange={(e) => onPlaybackCustomEndStepChange(Number(e.target.value))}
                    aria-label={t('animationEnd')}
                    className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-500 ${
                      themedClass(isLight, 'bg-slate-200', 'bg-white/10')
                    }`}
                  />
                </div>
              </div>
            )}

            {playbackPreload ? (
              <div className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-blue-400" />
                <div className="flex-1 min-w-0">
                  <div className={`flex items-center justify-between text-[10px] sm:text-[11px] ${
                    themedClass(isLight, 'text-slate-700', 'text-slate-300')
                  }`}>
                    <span className="truncate">{t('playbackPreparing')}</span>
                    <span className="font-mono shrink-0">{playbackPreload.done}/{playbackPreload.total}</span>
                  </div>
                  <div className={`mt-1 h-1 rounded-full overflow-hidden ${themedClass(isLight, 'bg-slate-200', 'bg-white/10')}`}>
                    <div
                      className="h-full bg-blue-500 transition-all duration-200 ease-out"
                      style={{ width: `${Math.round((playbackPreload.done / Math.max(1, playbackPreload.total)) * 100)}%` }}
                    />
                  </div>
                </div>
                <button
                  onClick={onPlaybackToggle}
                  className={`shrink-0 border rounded-md px-2 py-1 text-[10px] sm:text-[11px] transition-colors ${
                    isLight
                      ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                      : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
                  }`}
                >
                  {t('playbackCancel')}
                </button>
              </div>
            ) : hasPlaybackSession ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <button
                    onClick={onPlaybackToggle}
                    title={isPlaying ? t('playbackPause') : t('playbackPlay')}
                    aria-label={isPlaying ? t('playbackPause') : t('playbackPlay')}
                    className={`shrink-0 flex items-center justify-center rounded-md border w-9 h-9 sm:w-8 sm:h-8 transition-colors ${
                      isLight
                        ? 'bg-slate-900 hover:bg-slate-700 border-slate-900 text-white'
                        : 'bg-blue-500/80 hover:bg-blue-500 border-blue-400/60 text-white'
                    }`}
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, playbackFrames.length - 1)}
                    step={1}
                    value={Math.min(playbackIndex, playbackFrames.length - 1)}
                    onChange={(e) => onPlaybackSeek(Number(e.target.value))}
                    aria-label={t('playbackSeekAria')}
                    className={`flex-1 min-w-0 h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-500 ${
                      themedClass(isLight, 'bg-slate-200', 'bg-white/10')
                    }`}
                  />
                  <span className="shrink-0 inline-flex">
                    {(['gif', 'webm'] as const).map((format, index) => {
                      const isWriting = playbackDownloadFormat === format;
                      return (
                        <button
                          key={format}
                          onClick={() => onPlaybackDownload(format)}
                          disabled={playbackDownloadFormat !== null}
                          title={`${t('playbackDownload')} — ${format.toUpperCase()} · ${t('playbackDownloadHint')}`}
                          aria-label={`${t('playbackDownload')} ${format.toUpperCase()}`}
                          className={`flex items-center justify-center gap-1 border px-1.5 h-9 sm:h-8 text-[10px] font-medium tabular-nums transition-colors disabled:opacity-60 disabled:cursor-wait ${
                            index === 0 ? 'rounded-l-md' : 'rounded-r-md -ml-px'
                          } ${
                            isLight
                              ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                              : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
                          }`}
                        >
                          {isWriting
                            ? <Loader2 className="w-3 h-3 animate-spin" />
                            : index === 0 ? <Download className="w-3 h-3" /> : null}
                          {isWriting && playbackDownloadProgress > 0
                            ? `${playbackDownloadProgress}%`
                            : format.toUpperCase()}
                        </button>
                      );
                    })}
                  </span>
                  <button
                    onClick={onPlaybackStop}
                    title={t('playbackStop')}
                    aria-label={t('playbackStop')}
                    className={`shrink-0 flex items-center justify-center rounded-md border w-9 h-9 sm:w-8 sm:h-8 transition-colors ${
                      isLight
                        ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                        : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
                    }`}
                  >
                    <Square className="w-3 h-3" />
                  </button>
                </div>
                {/* The range and quality controls stay live during a session, but pressing play
                    replays the cached sequence — so when the selection no longer matches what is
                    on screen, say so and offer the rebuild rather than letting them look inert. */}
                {hasPlaybackSession && (
                  <div className={`rounded-md border ${themedClass(isLight, 'border-slate-300 bg-white', 'border-white/10 bg-black/20')}`}>
                    <button
                      onClick={() => setAreFileSettingsOpen((previous) => !previous)}
                      aria-expanded={areFileSettingsOpen}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1 text-[10px] transition-colors ${
                        themedClass(isLight, 'text-slate-600 hover:text-slate-900', 'text-slate-400 hover:text-slate-200')
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Wrench className="w-3 h-3 shrink-0" />
                        {t('playbackFileSettings')}
                      </span>
                      <span className="font-mono opacity-70">{areFileSettingsOpen ? '−' : '+'}</span>
                    </button>
                    {areFileSettingsOpen && (
                      <div className={`px-2 pb-2 pt-1 space-y-1.5 text-[10px] border-t ${
                        themedClass(isLight, 'border-slate-200 text-slate-600', 'border-white/10 text-slate-400')
                      }`}>
                        <p className={themedClass(isLight, 'text-slate-500', 'text-slate-500')}>{t('playbackFileSettingsHint')}</p>
                        {([
                          [t('animationGifColorCount'), [64, 128, 256], gifColorCount, (v: number) => onGifColorCountChange(v as 64 | 128 | 256), (v: number) => String(v)],
                        ] as const).map(([label, choices, value, onChange, render]) => (
                          <div key={label} className="flex items-center justify-between gap-2">
                            <span className="truncate">{label}</span>
                            <span className="inline-flex shrink-0">
                              {choices.map((choice, index) => (
                                <button
                                  key={choice}
                                  onClick={() => onChange(choice)}
                                  className={`border px-1.5 py-0.5 transition-colors ${
                                    index === 0 ? 'rounded-l' : index === choices.length - 1 ? 'rounded-r -ml-px' : '-ml-px'
                                  } ${
                                    value === choice
                                      ? isLight ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white/20 border-white/30 text-white'
                                      : isLight ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700' : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
                                  }`}
                                >
                                  {render(choice)}
                                </button>
                              ))}
                            </span>
                          </div>
                        ))}
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">{t('animationGifPaletteMode')}</span>
                          <span className="inline-flex shrink-0">
                            {(['per-frame', 'global'] as const).map((mode, index) => (
                              <button
                                key={mode}
                                onClick={() => onGifPaletteModeChange(mode)}
                                className={`border px-1.5 py-0.5 transition-colors ${index === 0 ? 'rounded-l' : 'rounded-r -ml-px'} ${
                                  gifPaletteMode === mode
                                    ? isLight ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white/20 border-white/30 text-white'
                                    : isLight ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700' : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
                                }`}
                              >
                                {t(mode === 'per-frame' ? 'animationPaletteModePerFrame' : 'animationPaletteModeGlobal')}
                              </button>
                            ))}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">{t('animationGifDither')}</span>
                          <span className="inline-flex shrink-0">
                            {([
                              ['none', 'animationDitherNone'],
                              ['low', 'animationDitherLow'],
                              ['medium', 'animationDitherMedium'],
                              ['high', 'animationDitherHigh'],
                            ] as const).map(([level, levelKey], index) => (
                              <button
                                key={level}
                                onClick={() => onGifDitherLevelChange(level)}
                                className={`border px-1.5 py-0.5 transition-colors ${
                                  index === 0 ? 'rounded-l' : index === 3 ? 'rounded-r -ml-px' : '-ml-px'
                                } ${
                                  gifDitherLevel === level
                                    ? isLight ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white/20 border-white/30 text-white'
                                    : isLight ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700' : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
                                }`}
                              >
                                {t(levelKey)}
                              </button>
                            ))}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">{t('animationGifFinalPause')}</span>
                          {/* Buttons rather than a slider: these four are the values the encoder,
                              share links and the export script all agree on. The slider offered 0 s
                              and 1.5 s, which a link silently turned back into 0.1 s, and showed the
                              0.1 s default with its thumb on 0. */}
                          <span className="inline-flex shrink-0">
                            {GIF_FINAL_PAUSE_CHOICES.map((pause, index) => (
                              <button
                                key={pause}
                                onClick={() => onGifFinalPauseChange(pause)}
                                aria-pressed={gifFinalPauseMs === pause}
                                className={`border px-1.5 py-0.5 font-mono tabular-nums transition-colors ${
                                  index === 0 ? 'rounded-l' : index === GIF_FINAL_PAUSE_CHOICES.length - 1 ? 'rounded-r -ml-px' : '-ml-px'
                                } ${
                                  gifFinalPauseMs === pause
                                    ? isLight ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white/20 border-white/30 text-white'
                                    : isLight ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700' : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
                                }`}
                              >
                                {pause / 1000}s
                              </button>
                            ))}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">{t('animationWebmQuality')}</span>
                          <span className="inline-flex items-center gap-1.5 shrink-0">
                            <input
                              type="range"
                              min={0.5}
                              max={1}
                              step={0.05}
                              value={webmQuality}
                              onChange={(e) => onWebmQualityChange(Number(e.target.value))}
                              aria-label={t('animationWebmQuality')}
                              className={`w-20 h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-500 ${
                                themedClass(isLight, 'bg-slate-200', 'bg-white/10')
                              }`}
                            />
                            <span className="font-mono tabular-nums w-8 text-right">{Math.round(webmQuality * 100)}%</span>
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {isPlaybackStale && (
                  <button
                    onClick={onPlaybackRelaunch}
                    className={`w-full flex items-center justify-center gap-1.5 border rounded-md px-2 py-1.5 text-[10px] sm:text-[11px] font-medium transition-colors ${
                      isLight
                        ? 'bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900'
                        : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-200'
                    }`}
                  >
                    <RefreshCw className="w-3 h-3 shrink-0" />
                    {playbackFramePreview
                      ? `${t('playbackRelaunch')} · ${t('playbackFramesCount').replace('{count}', String(playbackFramePreview.count))}`
                      : t('playbackRelaunch')}
                  </button>
                )}
                <div className={`flex items-center justify-between gap-2 text-[10px] ${
                  themedClass(isLight, 'text-slate-600', 'text-slate-400')
                }`}>
                  <span className="font-mono truncate">
                    {playbackFrames[Math.min(playbackIndex, playbackFrames.length - 1)].slice(11)}
                    {' · '}
                    {t('playbackFrameOf')
                      .replace('{current}', String(playbackIndex + 1))
                      .replace('{total}', String(playbackFrames.length))}
                  </span>
                  <span className="hidden sm:inline font-mono truncate opacity-80">{playbackRangeLabel}</span>
                  {playbackSkippedCount > 0 && (
                    <span
                      className={`shrink-0 ${themedClass(isLight, 'text-amber-700', 'text-amber-300')}`}
                      title={t('playbackSkipped').replace('{count}', String(playbackSkippedCount))}
                    >
                      {t('playbackSkipped').replace('{count}', String(playbackSkippedCount))}
                    </span>
                  )}
                  <span className={`inline-flex sm:hidden items-center gap-1.5 shrink-0 text-[10px] ${
                    themedClass(isLight, 'text-slate-600', 'text-slate-400')
                  }`}>
                    {playbackSpeedControls}
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className={`flex items-center justify-between gap-2 text-[10px] ${
                  themedClass(isLight, 'text-slate-600', 'text-slate-400')
                }`}>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    {t('playbackQuality')}
                    {playbackQualityChoices.map((quality, index) => (
                      <button
                        key={quality}
                        onClick={() => onPlaybackQualityChange(quality)}
                        title={`${quality} px`}
                        className={`border rounded px-1.5 py-0.5 transition-colors ${
                          quality === playbackQuality
                            ? isLight ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white/20 border-white/30 text-white'
                            : isLight ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700' : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-300'
                        }`}
                      >
                        {t(index === 0 ? 'playbackQualityFast' : index === 1 ? 'playbackQualityBalanced' : 'playbackQualityDetailed')}
                      </button>
                    ))}
                  </span>
                  {playbackFramePreview && (
                    <span className="font-mono truncate text-right">
                      {t('playbackResolvedRange')
                        .replace('{start}', playbackFramePreview.start.replace('T', ' '))
                        .replace('{end}', playbackFramePreview.end.replace('T', ' '))}
                    </span>
                  )}
                </div>
                <button
                  onClick={onPlaybackToggle}
                  className={`w-full flex items-center justify-center gap-2 border rounded-md px-2 py-2 sm:py-1.5 text-[11px] sm:text-xs font-medium transition-colors ${
                    isLight
                      ? 'bg-slate-900 hover:bg-slate-700 border-slate-900 text-white'
                      : 'bg-blue-500/80 hover:bg-blue-500 border-blue-400/60 text-white'
                  }`}
                >
                  <Play className="w-3.5 h-3.5 shrink-0" />
                  {t('playbackStart')}
                  {playbackFramePreview && (
                    <span className="font-mono opacity-80">
                      · {t('playbackFramesCount').replace('{count}', String(playbackFramePreview.count))}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <DateField
            max={latestAvailableTime.split('T')[0]}
            value={datePart}
            onCommit={(date) => onTimeChange(`${date}T${timePart}`)}
            label={t('dateLabel')}
            className={`sm:w-[10rem] w-full border rounded-md px-2 py-1.5 text-[11px] sm:text-xs outline-none focus:border-blue-500 cursor-pointer ${
              isLight
                ? 'bg-slate-100 border-slate-300 text-slate-900'
                : 'bg-[#222] border-white/10 text-white [&::-webkit-calendar-picker-indicator]:filter [&::-webkit-calendar-picker-indicator]:invert'
            }`}
          />

          <div className="flex-1 min-w-0">
            <input
              type="range"
              min={0}
              max={23 * 60 + 50}
              step={10}
              value={displayedMinutes}
              aria-label={t('timeSliderAria')}
              aria-valuetext={`${datePart} ${displayedHour}:${displayedMinute} UTC`}
              onPointerDown={beginScrub}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (scrubRef.current !== null) moveScrub(next);
                else updateTimeFromTotalMinutes(next);
              }}
              onPointerUp={commitScrub}
              onPointerCancel={commitScrub}
              onLostPointerCapture={commitScrub}
              onBlur={commitScrub}
              className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-blue-500 ${
                themedClass(isLight, 'bg-slate-300', 'bg-white/10')
              }`}
            />
            <div className={`mt-1 flex justify-between text-[9px] sm:text-[10px] font-mono ${
              themedClass(isLight, 'text-slate-500', 'text-slate-500')
            }`}>
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>23:50</span>
            </div>
          </div>

          <button
            onClick={() => setIsMobileActionsExpanded((prev) => !prev)}
            className={`sm:hidden border rounded-md px-2 py-1 text-[11px] transition-colors ${
              isLight
                ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
            }`}
          >
            {isMobileActionsExpanded ? t('hideActions') : t('showActions')}
          </button>

          {/* 7 actions: rows of 3 on mobile rather than one wide grid, which would squeeze
              each button well below the ~44px minimum touch target on narrow phones. Unchanged
              single flex row from sm: up. */}
          <div className={`${isMobileActionsExpanded ? 'grid' : 'hidden'} grid-cols-3 gap-1 sm:flex sm:items-stretch sm:gap-1 sm:!flex`}>
            <button
              onClick={() => updateTimeFromTotalMinutes(totalMinutes - 30)}
              className={`border rounded-md px-2 py-1 text-[11px] transition-colors ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                  : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
              }`}
            >
              -30m
            </button>
            <button
              onClick={() => updateTimeFromTotalMinutes(totalMinutes - 10)}
              className={`border rounded-md px-2 py-1 text-[11px] transition-colors ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                  : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
              }`}
            >
              -10m
            </button>
            <button
              onClick={() => updateTimeFromTotalMinutes(totalMinutes + 10)}
              className={`border rounded-md px-2 py-1 text-[11px] transition-colors ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                  : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
              }`}
            >
              +10m
            </button>
            <button
              onClick={() => updateTimeFromTotalMinutes(totalMinutes + 30)}
              className={`border rounded-md px-2 py-1 text-[11px] transition-colors ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                  : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
              }`}
            >
              +30m
            </button>
            {/* Issue #78: the animation lives in the time dock rather than the export modal — it
                is a way of *looking* at the imagery, not of producing a file. The button opens the
                panel rather than starting straight away: preparing a sequence costs a render per
                frame, which is not something to trigger by a stray click. */}
            <button
              onClick={onAnimationPanelToggle}
              title={t('playbackPanelToggle')}
              aria-label={t('playbackPanelToggle')}
              aria-expanded={showAnimationPanel}
              className={`flex items-center justify-center gap-1 border rounded-md px-2 py-1 text-[11px] transition-colors ${
                showAnimationPanel || hasPlaybackSession || playbackPreload
                  ? isLight
                    ? 'bg-blue-600 hover:bg-blue-700 border-blue-600 text-white'
                    : 'bg-blue-500/80 hover:bg-blue-500 border-blue-400/60 text-white'
                  : isLight
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                    : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
              }`}
            >
              <Film className="w-3.5 h-3.5 shrink-0" />
            </button>
            <button
              onClick={onLatest}
              disabled={isSyncingLatest}
              title={t('latestSyncingHint')}
              className={`flex items-center justify-center gap-1 border rounded-md px-2 py-1 text-[11px] transition-colors disabled:opacity-70 disabled:cursor-wait ${
                isLight
                  ? 'bg-slate-900 hover:bg-slate-700 border-slate-900 text-white'
                  : 'bg-[#333] hover:bg-[#444] border-white/10 text-white'
              }`}
            >
              {isSyncingLatest && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              {t('latest')}
            </button>
            {/* Issue #50. Paused-vs-active is a real distinction worth surfacing: auto-update
                only advances while you are on the latest slot, so scrubbing into the past
                suspends it until you come back — without this the toggle would look broken. */}
            <button
              onClick={onAutoUpdateToggle}
              title={
                autoUpdateEnabled
                  ? (isAtLatest ? t('autoUpdateOnHint') : t('autoUpdatePaused'))
                  : t('autoUpdateOffHint')
              }
              aria-pressed={autoUpdateEnabled}
              // The visible label is just "Auto" for width, which would otherwise collide with the
              // theme switch's own "Auto" option — two controls with the same accessible name.
              aria-label={t('autoUpdateAriaLabel')}
              className={`flex items-center justify-center gap-1 border rounded-md px-2 py-1 text-[11px] transition-colors ${
                autoUpdateEnabled
                  ? (isAtLatest
                    ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-600 text-white'
                    : 'bg-amber-600/80 hover:bg-amber-600 border-amber-600 text-white')
                  : isLight
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                    : 'bg-[#222] hover:bg-[#333] border-white/10 text-slate-200'
              }`}
            >
              <RefreshCw className={`w-3 h-3 shrink-0 ${autoUpdateEnabled && isAtLatest ? 'animate-spin [animation-duration:3s]' : ''}`} />
              {t('autoUpdate')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
