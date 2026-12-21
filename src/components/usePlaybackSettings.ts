import { useEffect, useState } from 'react';

import { getStepFromUtcValue } from './animationRange';
import {
  DAY_MAX_STEP,
  DEFAULT_PLAYBACK_FPS,
  DEFAULT_PLAYBACK_QUALITY,
  MAX_PLAYBACK_FPS,
  MIN_PLAYBACK_FPS,
  PLAYBACK_QUALITY_CHOICES,
  type PlaybackQuality,
} from './animationSettings';
import type { GifDitherLevel, GifFinalPauseMs, GifPaletteMode } from './dualMapExport';
import { readStoredJson, safeSetLocalStorage, sanitizeUtcDateValue, STORAGE_KEYS } from './dualMapViewerShared';
import type { AnimationPreset, ShareSnapshot } from './shareSnapshot';
import { useCustomAnimationRange } from './useCustomAnimationRange';

/** What the animation panel sets: range, speed, size, boomerang, and the GIF and WebM files. */
export function usePlaybackSettings(options: {
  currentTime: string;
  latestAvailableDatePart: string;
  latestAvailableTime: string;
  sharedSnapshot: Partial<ShareSnapshot> | null;
}) {
  const {
    currentTime,
    latestAvailableDatePart,
    latestAvailableTime,
    sharedSnapshot,
  } = options;

  // A share link outranks what this browser remembers, for the same reason it does for every other
  // setting: the link describes a view someone chose to send.
  const [playbackFps, setPlaybackFps] = useState<number>(() => {
    const value = sharedSnapshot?.playbackFps ?? readStoredJson<number>(STORAGE_KEYS.playbackFps, DEFAULT_PLAYBACK_FPS);
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.max(MIN_PLAYBACK_FPS, Math.min(MAX_PLAYBACK_FPS, Math.round(value)))
      : DEFAULT_PLAYBACK_FPS;
  });
  const [playbackBoomerang, setPlaybackBoomerang] = useState<boolean>(() => (
    typeof sharedSnapshot?.playbackBoomerang === 'boolean'
      ? sharedSnapshot.playbackBoomerang
      : readStoredJson<boolean>(STORAGE_KEYS.playbackBoomerang, false) === true
  ));
  const [playbackQuality, setPlaybackQuality] = useState<PlaybackQuality>(() => {
    const value = sharedSnapshot?.playbackQuality ?? readStoredJson<unknown>(STORAGE_KEYS.playbackQuality, DEFAULT_PLAYBACK_QUALITY);
    return PLAYBACK_QUALITY_CHOICES.find((choice) => choice === value) ?? DEFAULT_PLAYBACK_QUALITY;
  });
  const [playbackPreset, setPlaybackPreset] = useState<AnimationPreset>(() => {
    const value = sharedSnapshot?.playbackPreset ?? readStoredJson<unknown>(STORAGE_KEYS.playbackPreset, '3h');
    return value === '3h' || value === '6h' || value === '12h' || value === 'custom' ? value : '3h';
  });
  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.playbackFps, JSON.stringify(playbackFps));
  }, [playbackFps]);
  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.playbackPreset, JSON.stringify(playbackPreset));
  }, [playbackPreset]);
  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.playbackQuality, JSON.stringify(playbackQuality));
  }, [playbackQuality]);
  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.playbackBoomerang, JSON.stringify(playbackBoomerang));
  }, [playbackBoomerang]);
  const [gifColorCount, setGifColorCount] = useState<64 | 128 | 256>(() => {
    const value = sharedSnapshot?.gifColorCount;
    return value === 64 || value === 128 || value === 256 ? value : 128;
  });
  const [gifPaletteMode, setGifPaletteMode] = useState<GifPaletteMode>(() => {
    const value = sharedSnapshot?.gifPaletteMode;
    return value === 'global' || value === 'per-frame' ? value : 'per-frame';
  });
  const [gifDitherLevel, setGifDitherLevel] = useState<GifDitherLevel>(() => {
    const value = sharedSnapshot?.gifDitherLevel;
    return value === 'none' || value === 'low' || value === 'medium' || value === 'high' ? value : 'none';
  });
  const [gifFinalPauseMs, setGifFinalPauseMs] = useState<GifFinalPauseMs>(() => {
    const value = sharedSnapshot?.gifFinalPauseMs;
    return value === 100 || value === 500 || value === 1000 || value === 2000 ? value : 100;
  });
  const [webmQuality, setWebmQuality] = useState(() => {
    const value = Number(sharedSnapshot?.webmQuality);
    return Number.isFinite(value) && typeof sharedSnapshot?.webmQuality === 'number'
      ? Math.max(0.5, Math.min(1, value))
      : 0.8;
  });
  // A step is only usable as a finite number: anything else from a link or from storage would put
  // NaN in the range and "NaN:NaN" on the sliders.
  const readStep = (shared: unknown, key: string, fallback: number): number => {
    const value = typeof shared === 'number' ? shared : readStoredJson<unknown>(key, fallback);
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.max(0, Math.min(DAY_MAX_STEP, Math.round(value)))
      : fallback;
  };
  const playbackRange = useCustomAnimationRange({
    initialDate: sanitizeUtcDateValue(sharedSnapshot?.playbackCustomDate)
      ?? sanitizeUtcDateValue(readStoredJson<string | null>(STORAGE_KEYS.playbackCustomDate, null))
      ?? currentTime.split('T')[0],
    initialStartStep: readStep(
      sharedSnapshot?.playbackCustomStartStep,
      STORAGE_KEYS.playbackCustomStartStep,
      Math.max(0, getStepFromUtcValue(latestAvailableTime) - 18),
    ),
    initialEndStep: readStep(
      sharedSnapshot?.playbackCustomEndStep,
      STORAGE_KEYS.playbackCustomEndStep,
      getStepFromUtcValue(latestAvailableTime),
    ),
    latestAvailableTime,
    latestAvailableDatePart,
  });

  useEffect(() => {
    safeSetLocalStorage(STORAGE_KEYS.playbackCustomDate, JSON.stringify(playbackRange.date));
    safeSetLocalStorage(STORAGE_KEYS.playbackCustomStartStep, JSON.stringify(playbackRange.startStep));
    safeSetLocalStorage(STORAGE_KEYS.playbackCustomEndStep, JSON.stringify(playbackRange.endStep));
  }, [playbackRange.date, playbackRange.startStep, playbackRange.endStep]);

  return {
    gifColorCount,
    gifDitherLevel,
    gifFinalPauseMs,
    gifPaletteMode,
    playbackBoomerang,
    playbackFps,
    playbackPreset,
    playbackQuality,
    playbackRange,
    setGifColorCount,
    setGifDitherLevel,
    setGifFinalPauseMs,
    setGifPaletteMode,
    setPlaybackBoomerang,
    setPlaybackFps,
    setPlaybackPreset,
    setPlaybackQuality,
    setWebmQuality,
    webmQuality,
  };
}

export type PlaybackSettings = ReturnType<typeof usePlaybackSettings>;
