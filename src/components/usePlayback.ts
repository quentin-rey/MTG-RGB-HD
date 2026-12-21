import { useEffect, useRef, useState, type RefObject } from 'react';
import type * as L from 'leaflet';

import { buildAnimationFrameTimes, type AnimationRangeSpec } from './animationRange';
import { MAX_ANIMATION_EXPORT_FRAMES } from './animationSettings';
import type { ExportSource, RenderSettings } from './dualMapExport';
import { getExportFileBaseName, type BaseProduct, type ExportKind } from './dualMapViewerShared';
import { isWmsCorsBlocked, RENDER_CANCELLED, WMS_TIME_UNAVAILABLE } from './exportErrors';
import type { Translator } from './i18n';
import { loadExport } from './loadExport';
import type { PlaybackSettings } from './usePlaybackSettings';

/**
 * Playback and export share one ceiling: since the animation panel became the only way to obtain
 * a GIF or a WebM, capping playback lower would have quietly removed twelve-hour animations.
 * Preparing that many frames takes minutes, which is why the launch button spells the count out.
 */
const MAX_ANIMATION_PLAYBACK_FRAMES = MAX_ANIMATION_EXPORT_FRAMES;

type PlaybackExitIntent = {
  mode: 'session' | 'preload';
  /** 'view' when the map was moved, 'time' when a control would change the displayed time. */
  reason: 'view' | 'time';
  /** Ran only if the user chooses to leave: the action that was held back. */
  apply?: () => void;
};

/**
 * The in-app animation: preparing its frames, playing them over the map, keeping them for a
 * replay, saving them as a file, and asking before anything ends the session (rule 8).
 */
export function usePlayback(options: {
  animationKind: ExportKind;
  autoUpdateEnabled: boolean;
  baseProduct: BaseProduct;
  buildRenderOptions: (map: L.Map, mapContainer: HTMLDivElement) => ExportSource;
  currentTime: string;
  isHdActive: boolean;
  latestAvailableTime: string;
  map2Instance: RefObject<L.Map | null>;
  map2Ref: RefObject<HTMLDivElement | null>;
  renderedWmsLayersKey: string;
  renderSettings: RenderSettings;
  setAutoUpdateEnabled: (enabled: boolean) => void;
  setCurrentTime: (time: string) => void;
  setErrorMessage: (message: string | null) => void;
  setIsAdjustmentsOpen: (open: boolean) => void;
  setIsOverlaysOpen: (open: boolean) => void;
  settings: PlaybackSettings;
  t: Translator;
}) {
  const {
    animationKind,
    autoUpdateEnabled,
    baseProduct,
    buildRenderOptions,
    currentTime,
    isHdActive,
    latestAvailableTime,
    map2Instance,
    map2Ref,
    renderedWmsLayersKey,
    renderSettings,
    setAutoUpdateEnabled,
    setCurrentTime,
    setErrorMessage,
    setIsAdjustmentsOpen,
    setIsOverlaysOpen,
    settings,
    t,
  } = options;
  const {
    gifColorCount,
    gifDitherLevel,
    gifFinalPauseMs,
    gifPaletteMode,
    playbackBoomerang,
    playbackFps,
    playbackPreset,
    playbackQuality,
    playbackRange,
    webmQuality,
  } = settings;
  const {
    activeLayers: renderedLayers,
    overlays,
    overlayOpacity,
    overlayBlend,
    rainMinimum,
    fireHotspotEnabled,
    fireHotspotMinBrightness,
    fireHotspotMinRedBlueDiff,
    fireHotspotOpacity,
    irStyle,
    visBrightness,
    visContrast,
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
    rgbSaturation,
    rgbHdOpacity,
    sandwichOpacity,
    autoReduceVisAtNight,
    mapOptions,
    language,
  } = renderSettings;

  // In-app animation (issue #78). `playbackFrames` is the resolved sequence for the current
  // session, `playbackIndex` the frame on screen; `isPlaybackActive` is what tells the map hook to
  // switch times without waiting, since every frame has already been warmed.
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackFrames, setPlaybackFrames] = useState<string[]>([]);
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [playbackPreload, setPlaybackPreload] = useState<{ done: number; total: number } | null>(null);
  const [playbackUrls, setPlaybackUrls] = useState<string[]>([]);
  const playbackCancelRef = useRef<(() => void) | null>(null);
  // Set when starting an animation turned auto-update off, so leaving it can turn it back on.
  // Without this the switch-off was permanent — and persisted — for a setting the user never touched.
  const autoUpdateSuspendedRef = useRef(false);

  const playbackRangeSpec: AnimationRangeSpec = {
    preset: playbackPreset,
    customStart: playbackRange.start,
    customEnd: playbackRange.end,
  };

  const mapAnimationErrorCode = (code: string): string => {
    if (code === 'animation-max-export-frames') return t('animationMaxExportFramesError');
    if (code === 'animation-export-too-few-frames') return t('animationExportTooFewFramesError');
    if (code === 'animation-custom-future-end') return t('animationCustomFutureEndError');
    if (code === 'animation-custom-too-short') return t('animationCustomTooShortError');
    if (code === 'animation-custom-too-long') return t('animationCustomTooLongError');
    return t('animationRangeError');
  };

  /**
   * Frames already rendered, kept after the animation is closed so that reopening it with the same
   * settings costs nothing. The signature covers everything a frame's pixels depend on — the range,
   * the layers, every image adjustment, and the map's framing — so a stale set can never be
   * replayed as if it described the current view.
   */
  const playbackCacheRef = useRef<{
    renderKey: string;
    /** The range *selection* the frames were built from, not the resolved list — see startPlayback. */
    rangeSpec: string;
    frames: string[];
    urls: string[];
    blobs: Blob[];
    /** Slots MTG had no image for, so a replay from the cache reports the same gaps. */
    skippedCount: number;
  } | null>(null);
  const playbackRenderedViewRef = useRef<{ lat: number; lng: number; zoom: number } | null>(null);
  // Set while we put the map back ourselves, so the guard below doesn't mistake it for the user
  // moving the map again.
  const restoringPlaybackViewRef = useRef(false);
  const [playbackExitPrompt, setPlaybackExitPrompt] = useState<PlaybackExitIntent | null>(null);

  // The animation panel's visibility. Owned here rather than by TimeDock because the `A` shortcut
  // opens it, and because the auto-open below needs the playback state anyway.
  const [isAnimationPanelOpen, setIsAnimationPanelOpen] = useState(false);
  // What the sequence currently on screen was built from. Lets the panel say so when the range or
  // quality controls no longer describe what is playing — they stay live during a session, and
  // silently doing nothing until the next launch is what made them look broken.
  const [playbackLoadedSpec, setPlaybackLoadedSpec] = useState<{ quality: number; frames: string[] } | null>(null);
  // How many ten-minute slots MTG had no image for. Surfaced in the panel so a 73-frame request
  // that yields 71 frames reads as the archive having gaps, not as the app losing frames.
  const [playbackSkippedCount, setPlaybackSkippedCount] = useState(0);
  const hasPlaybackOverlay = playbackUrls.length > 0;
  const isPreparingPlayback = playbackPreload !== null;

  const releasePlaybackCache = () => {
    playbackCacheRef.current?.urls.forEach((url) => URL.revokeObjectURL(url));
    playbackCacheRef.current = null;
  };

  const buildPlaybackRenderKey = (): string => {
    const map = map2Instance.current;
    const container = map2Ref.current;
    const view = map && container
      ? `${map.getCenter().lat.toFixed(4)},${map.getCenter().lng.toFixed(4)},${map.getZoom()},${container.clientWidth}x${container.clientHeight}`
      : 'no-map';
    return [
      animationKind, playbackQuality, view,
      `${baseProduct}:${renderedLayers.rgb}${renderedLayers.vis}${renderedLayers.ir}`,
      overlays.join('+'), overlays.map((id) => `${overlayOpacity[id]}${overlayBlend[id]}`).join('+'), rainMinimum,
      fireHotspotEnabled, fireHotspotMinBrightness, fireHotspotMinRedBlueDiff, fireHotspotOpacity,
      irStyle, visBrightness, visContrast,
      hdEnhanceEnabled, hdEnhanceHighlightProtection, hdEnhanceLocalContrast, hdEnhanceNoiseReduction,
      hdEnhancePreset, hdEnhanceRadius, hdEnhanceSaturationAdjust, hdEnhanceShadowProtection,
      hdEnhanceSharpen, hdEnhanceStrength,
      rgbSaturation, rgbHdOpacity, sandwichOpacity, autoReduceVisAtNight,
      JSON.stringify(mapOptions), language,
    ].join('|');
  };

  /** Pauses without leaving: the frame on screen stays on screen. */
  const pausePlayback = () => setIsPlaying(false);

  /** Leaves the animation. The frame you were on becomes the current time (issue #78). */
  const closePlayback = () => {
    playbackCancelRef.current?.();
    playbackCancelRef.current = null;
    setIsPlaying(false);
    setPlaybackPreload(null);
    const landing = playbackFrames[Math.min(playbackIndexRef.current, playbackFrames.length - 1)];
    if (landing) setCurrentTime(landing);
    setPlaybackFrames([]);
    setPlaybackUrls([]);
    setPlaybackIndex(0);
    setPlaybackLoadedSpec(null);
    setPlaybackSkippedCount(0);
    // The rendered frames are kept: reopening the same animation is then instant.
  };

  const startPlayback = async () => {
    if (!map2Instance.current || !map2Ref.current) return;
    setErrorMessage(null);

    let frames: string[];
    try {
      frames = buildAnimationFrameTimes(playbackRangeSpec, currentTime, latestAvailableTime, MAX_ANIMATION_PLAYBACK_FRAMES);
    } catch (error) {
      setErrorMessage(mapAnimationErrorCode((error as Error).message));
      return;
    }

    // A new image arriving mid-sequence would move the view out from under the animation. Only
    // suspended: it comes back when the session ends (see the effect on `isPlaybackBusy`).
    if (autoUpdateEnabled) {
      autoUpdateSuspendedRef.current = true;
      setAutoUpdateEnabled(false);
    }
    setPlaybackIndex(0);

    const renderKey = buildPlaybackRenderKey();
    const rangeSpec = JSON.stringify(playbackRangeSpec);
    const cached = playbackCacheRef.current;
    /*
     * Reuse is keyed on the range *selection* — the preset and the custom bounds — rather than on
     * the resolved frame list. That is what makes the ordinary stop-and-replay free: closing the
     * animation moves the current time onto the frame you stopped at, which shifts a preset's
     * anchor and therefore its frame list, while the selection itself has not changed.
     *
     * The previous version inferred that from `cached.frames.indexOf(currentTime) >= 0`, which is
     * always true — the current time is where the animation was opened from, so it is necessarily
     * one of the frames already rendered. Picking a different range and pressing "Recharger" then
     * replayed the old sequence with no render at all (issue #91).
     */
    if (cached && cached.renderKey === renderKey && cached.rangeSpec === rangeSpec) {
      // Resume on the frame being viewed when it belongs to the sequence, otherwise from the top.
      const resumeIndex = cached.frames.indexOf(currentTime);
      playbackRenderedViewRef.current = {
        lat: map2Instance.current.getCenter().lat,
        lng: map2Instance.current.getCenter().lng,
        zoom: map2Instance.current.getZoom(),
      };
      setPlaybackFrames(cached.frames);
      setPlaybackUrls(cached.urls);
      setPlaybackIndex(resumeIndex >= 0 ? resumeIndex : 0);
      setPlaybackSkippedCount(cached.skippedCount);
      setPlaybackLoadedSpec({ quality: playbackQuality, frames: cached.frames });
      setIsPlaying(true);
      return;
    }

    const map = map2Instance.current;
    playbackRenderedViewRef.current = {
      lat: map.getCenter().lat,
      lng: map.getCenter().lng,
      zoom: map.getZoom(),
    };
    setPlaybackPreload({ done: 0, total: frames.length });
    let cancelled = false;
    const controller = new AbortController();
    playbackCancelRef.current = () => { cancelled = true; controller.abort(); };

    try {
      // The same renderer the GIF and WebM exports use, so what plays is what an export of the
      // same range produces. Playing off Leaflet's own tiles instead was measured at 58% of the
      // time showing a blank map: `setParams` drops every tile on each frame, and at 8 frames a
      // second the grid never finishes coming back before the next one wipes it again.
      // Slots MTG never published are dropped by the renderer; the frame list has to lose them too
      // or the timestamps on screen would drift off the images being shown.
      let skippedFrames: string[] = [];
      const { renderAnimationFrameBlobs } = await loadExport();
      const blobs = await renderAnimationFrameBlobs({
        onSkippedFrames: (times) => { skippedFrames = times; },
        frameTimes: frames,
        kind: animationKind,
        maxDimension: playbackQuality,
        imageFormat: 'jpeg',
        signal: controller.signal,
        ...buildRenderOptions(map2Instance.current, map2Ref.current),
        onFrameProgress: (fraction) => {
          if (cancelled) return;
          setPlaybackPreload({ done: Math.round(fraction * frames.length), total: frames.length });
        },
      });

      if (cancelled) {
        setPlaybackPreload(null);
        return;
      }
      const skipped = new Set(skippedFrames);
      const renderedFrames = skipped.size > 0 ? frames.filter((frame) => !skipped.has(frame)) : frames;
      const urls = blobs.map((blob) => URL.createObjectURL(blob));
      releasePlaybackCache();
      playbackCacheRef.current = { renderKey, rangeSpec, frames: renderedFrames, urls, blobs, skippedCount: skipped.size };
      playbackCancelRef.current = null;
      setPlaybackFrames(renderedFrames);
      setPlaybackUrls(urls);
      setPlaybackSkippedCount(skipped.size);
      setPlaybackLoadedSpec({ quality: playbackQuality, frames: renderedFrames });
      setPlaybackPreload(null);
      setIsPlaying(true);
    } catch (error) {
      setPlaybackPreload(null);
      playbackCancelRef.current = null;
      // The user asked for this one; it is not a failure to report back to them.
      if (cancelled || (error instanceof Error && error.message === RENDER_CANCELLED)) return;
      console.error('Playback preparation failed:', error);
      const message = error instanceof Error && error.message === WMS_TIME_UNAVAILABLE
        ? t('playbackNoImagery')
        : isWmsCorsBlocked(error) ? t('exportCorsBlocked') : t('playbackPrepareFailed');
      setErrorMessage(message);
    }
  };

  // Resolved before anything is rendered: a preset is anchored on the time being viewed, not on
  // the newest image (PR #75), and spelling the range out is the only way that reads as obvious.
  let playbackFramePreview: { count: number; start: string; end: string } | null = null;
  try {
    const preview = buildAnimationFrameTimes(playbackRangeSpec, currentTime, latestAvailableTime, MAX_ANIMATION_PLAYBACK_FRAMES);
    playbackFramePreview = {
      count: preview.length,
      start: preview[0],
      end: preview[preview.length - 1],
    };
  } catch {
    playbackFramePreview = null;
  }

  // Which format is being written, not merely whether one is: the spinner used to sit on the GIF
  // button whatever you had clicked.
  /** True when relaunching would produce something other than what is on screen. */
  const isPlaybackStale = playbackLoadedSpec !== null
    && playbackFramePreview !== null
    && (playbackLoadedSpec.quality !== playbackQuality
      || playbackLoadedSpec.frames.length !== playbackFramePreview.count
      || playbackLoadedSpec.frames[0] !== playbackFramePreview.start
      || playbackLoadedSpec.frames[playbackLoadedSpec.frames.length - 1] !== playbackFramePreview.end);

  const relaunchPlayback = () => {
    setIsPlaying(false);
    setPlaybackUrls([]);
    setPlaybackFrames([]);
    setPlaybackIndex(0);
    setPlaybackLoadedSpec(null);
    void startPlayback();
  };

  const [playbackDownloadFormat, setPlaybackDownloadFormat] = useState<'gif' | 'webm' | null>(null);
  const [playbackDownloadProgress, setPlaybackDownloadProgress] = useState(0);
  const isDownloadingPlayback = playbackDownloadFormat !== null;

  /**
   * Encodes the sequence already in memory into a GIF. No frame is rendered again: the animation
   * you just watched is exactly the one you get, at the quality it was prepared with.
   */
  const downloadPlaybackAnimation = async (format: 'gif' | 'webm') => {
    const cached = playbackCacheRef.current;
    if (!cached || cached.blobs.length === 0 || isDownloadingPlayback) return;
    if (!map2Instance.current || !map2Ref.current) return;

    setErrorMessage(null);
    setPlaybackDownloadFormat(format);
    setPlaybackDownloadProgress(0);
    try {
      const [{ saveAs }, { exportAnimationGif, exportAnimationWebm }] = await Promise.all([import('file-saver'), loadExport()]);
      // Resolution and speed are the playback's, deliberately: the promise of this button is that
      // the file is the animation you just watched, so offering a second set would break it.
      const shared = {
        frameBlobs: cached.blobs,
        frameTimes: cached.frames,
        // No render pass to account for, so the reported progress is the encode alone. Both
        // encoders reserve 0-45% for rendering, hence the rescale onto the remaining 55%.
        onProgress: (value: number) => setPlaybackDownloadProgress(
          Math.max(0, Math.min(100, Math.round(((value - 45) / 55) * 100))),
        ),
        fps: playbackFps,
        kind: animationKind,
        maxDimension: playbackQuality,
        ...buildRenderOptions(map2Instance.current, map2Ref.current),
      };

      const blob = format === 'gif'
        ? await exportAnimationGif({
            ...shared,
            colorCount: gifColorCount,
            paletteMode: gifPaletteMode,
            ditherLevel: gifDitherLevel,
            finalPauseMs: gifFinalPauseMs,
          })
        : await exportAnimationWebm({ ...shared, quality: webmQuality });

      const safeStart = cached.frames[0].replace('T', '_').replace(/:/g, '-');
      const safeEnd = cached.frames[cached.frames.length - 1].replace('T', '_').replace(/:/g, '-');
      const baseName = getExportFileBaseName(animationKind, isHdActive);
      saveAs(blob, `MTG_ANIMATION_${baseName}_${playbackQuality}px_${safeStart}_to_${safeEnd}.${format}`);
    } catch (error) {
      console.error('Playback download failed:', error);
      const message = error instanceof Error && error.message === 'webm-unsupported'
        ? t('animationExportWebmUnsupported')
        : isWmsCorsBlocked(error) ? t('exportCorsBlocked') : t('animationExportFailed');
      setErrorMessage(message);
    } finally {
      setPlaybackDownloadFormat(null);
      setPlaybackDownloadProgress(0);
    }
  };

  const togglePlayback = () => {
    if (playbackPreload) {
      playbackCancelRef.current?.();
      playbackCancelRef.current = null;
      setPlaybackPreload(null);
      return;
    }
    if (isPlaying) {
      pausePlayback();
      return;
    }
    if (playbackUrls.length > 0) {
      setIsPlaying(true);
      return;
    }
    void startPlayback();
  };

  /** Scrubbing pauses but stays in the animation — the overlay keeps showing the frame you land on. */
  const seekPlayback = (index: number) => {
    if (playbackFrames.length === 0) return;
    playbackDirectionRef.current = 1;
    setIsPlaying(false);
    setPlaybackIndex(Math.max(0, Math.min(playbackFrames.length - 1, index)));
  };

  // Advances the sequence. Wraps around: an animation of the last few hours is something you leave
  // running, not something that stops on the last frame.
  // Direction of travel, only ever -1 in boomerang mode. A ref because the interval updates the
  // index through a functional setState and must not be rebuilt every time the direction flips.
  const playbackDirectionRef = useRef(1);

  useEffect(() => {
    if (!isPlaying || playbackFrames.length === 0) return;
    const interval = window.setInterval(() => {
      setPlaybackIndex((previous) => {
        const lastIndex = playbackFrames.length - 1;
        if (lastIndex < 1) return 0;
        if (!playbackBoomerang) {
          playbackDirectionRef.current = 1;
          return previous >= lastIndex ? 0 : previous + 1;
        }
        // Turn around one frame short of each end, so the end frames are not shown twice in a row.
        let next = previous + playbackDirectionRef.current;
        if (next > lastIndex) {
          playbackDirectionRef.current = -1;
          next = lastIndex - 1;
        } else if (next < 0) {
          playbackDirectionRef.current = 1;
          next = 1;
        }
        return next;
      });
    }, Math.round(1000 / playbackFps));
    return () => window.clearInterval(interval);
  }, [isPlaying, playbackFrames, playbackFps, playbackBoomerang]);

  // Read by closePlayback, which runs outside this render and needs the frame actually on screen.
  const playbackIndexRef = useRef(playbackIndex);
  // Latest-ref, see above.
  // oxlint-disable-next-line react/refs
  playbackIndexRef.current = playbackIndex;

  // The frames were rendered for one framing of the map. Panning or zooming leaves them describing
  // a view that is no longer there, so the animation closes and the cache goes with it.
  useEffect(() => {
    const map = map2Instance.current;
    if (!map || (!hasPlaybackOverlay && !isPreparingPlayback)) return;
    const handleMove = () => {
      if (restoringPlaybackViewRef.current) return;
      if (isPreparingPlayback) {
        // Each frame is rendered from the map's bounds at the moment it is drawn, so letting the
        // render continue past a pan would mix two framings in one sequence.
        playbackCancelRef.current?.();
        playbackCancelRef.current = null;
        setPlaybackPreload(null);
        setPlaybackExitPrompt({ mode: 'preload', reason: 'view' });
        return;
      }
      setIsPlaying(false);
      setPlaybackExitPrompt({ mode: 'session', reason: 'view' });
    };
    map.on('movestart', handleMove);
    map.on('zoomstart', handleMove);
    return () => {
      map.off('movestart', handleMove);
      map.off('zoomstart', handleMove);
    };
    // Booleans, not the state itself: `playbackPreload` is a fresh object on every rendered frame,
    // so depending on it detached and reattached these Leaflet listeners once per frame — 73 times
    // over a twelve-hour sequence.
  }, [hasPlaybackOverlay, isPreparingPlayback, map2Instance]);

  const restorePlaybackView = () => {
    const map = map2Instance.current;
    const view = playbackRenderedViewRef.current;
    if (!map || !view) return;
    restoringPlaybackViewRef.current = true;
    map.setView([view.lat, view.lng], view.zoom, { animate: false });
    // Cleared after Leaflet has emitted its own move events for this programmatic change.
    window.setTimeout(() => { restoringPlaybackViewRef.current = false; }, 0);
  };

  const resumePlaybackAfterMove = () => {
    const intent = playbackExitPrompt;
    setPlaybackExitPrompt(null);
    if (!intent) return;
    // A time change never moved the map, so there is nothing to put back.
    if (intent.reason === 'view') restorePlaybackView();
    if (intent.mode === 'preload') {
      void startPlayback();
      return;
    }
    setIsPlaying(true);
  };

  const leavePlaybackAfterMove = () => {
    const intent = playbackExitPrompt;
    setPlaybackExitPrompt(null);
    // A moved map means the rendered frames can never be replayed as they are; a time change
    // leaves them perfectly valid, so the sequence stays cached for a later replay.
    if (intent?.reason === 'view') releasePlaybackCache();
    closePlayback();
    intent?.apply?.();
  };

  /**
   * Anything that would end a running animation goes through here: the time slider, the date
   * field, the ±10/30 min steps, "Dernier", and turning auto-update back on. Guarding only pans
   * and zooms would have made the rule impossible to remember — some gestures ask, others throw
   * the sequence away without a word (issue #78).
   *
   * Returns true when the action has been held back and the dialog is up.
   */
  const requestPlaybackExit = (apply: () => void): boolean => {
    if (!hasPlaybackOverlay && !isPreparingPlayback) return false;
    setIsPlaying(false);
    setPlaybackExitPrompt({
      mode: isPreparingPlayback ? 'preload' : 'session',
      reason: 'time',
      apply,
    });
    return true;
  };

  // The rendered frames belong to one layer set; keeping them across a toggle would replay the
  // wrong imagery.
  const playbackLayersKeyRef = useRef(renderedWmsLayersKey);
  // Must fire on a layer-set change and on nothing else: adding the playback state would re-run
  // this whenever a sequence starts or stops, throwing away the cache it exists to protect.
  useEffect(() => {
    if (playbackLayersKeyRef.current === renderedWmsLayersKey) return;
    playbackLayersKeyRef.current = renderedWmsLayersKey;
    releasePlaybackCache();
    // Deliberate: a layer-set change tears the session down, which releases blobs and sets state.
    // oxlint-disable-next-line react/set-state-in-effect
    if (hasPlaybackOverlay || isPreparingPlayback) closePlayback();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [renderedWmsLayersKey]);

  // A hidden tab throttles the timer; pause rather than close, so coming back resumes where it was.
  useEffect(() => {
    if (!isPlaying) return;
    const handleVisibility = () => {
      if (document.hidden) setIsPlaying(false);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isPlaying]);

  // Opens the panel when a sequence starts existing — on the rising edge only. Reacting to the
  // state itself reopened it the moment preparation turned into a ready sequence, undoing a fold
  // the user had just asked for. The falling edge is every way a session can end — closed,
  // cancelled during preparation, failed, or dropped by a layer change — which is why auto-update
  // is given back here rather than in each of those paths.
  const wasPlaybackBusyRef = useRef(false);
  const isPlaybackBusy = playbackFrames.length > 0 || isPreparingPlayback;
  useEffect(() => {
    if (isPlaybackBusy && !wasPlaybackBusyRef.current) {
      setIsAnimationPanelOpen(true);
      // Both live in the map's own layer, underneath the frames: left open, they would sit there
      // invisible for the whole sequence.
      setIsAdjustmentsOpen(false);
      setIsOverlaysOpen(false);
    }
    if (!isPlaybackBusy && wasPlaybackBusyRef.current && autoUpdateSuspendedRef.current) {
      autoUpdateSuspendedRef.current = false;
      setAutoUpdateEnabled(true);
    }
    wasPlaybackBusyRef.current = isPlaybackBusy;
  }, [isPlaybackBusy, setAutoUpdateEnabled, setIsAdjustmentsOpen, setIsOverlaysOpen]);

  useEffect(() => releasePlaybackCache, []);

  return {
    closePlayback,
    downloadPlaybackAnimation,
    hasPlaybackOverlay,
    isAnimationPanelOpen,
    isPlaybackStale,
    isPlaying,
    isPreparingPlayback,
    leavePlaybackAfterMove,
    playbackDownloadFormat,
    playbackDownloadProgress,
    playbackExitPrompt,
    playbackFramePreview,
    playbackFrames,
    playbackIndex,
    playbackPreload,
    playbackSkippedCount,
    playbackUrls,
    relaunchPlayback,
    requestPlaybackExit,
    resumePlaybackAfterMove,
    seekPlayback,
    setIsAnimationPanelOpen,
    togglePlayback,
  };
}
