/**
 * The animation's limits and choices, and the HD presets' slider values, shared by the app and
 * `scripts/export-composite.ts`. No runtime import here: the script runs in Node, where the app's
 * other modules, which read `import.meta.env` or the DOM, do not load.
 */
import type { HdEnhancementPreset } from './dualMapViewerShared';

export const TEN_MINUTES_MS = 10 * 60 * 1000;
export const MAX_ANIMATION_EXPORT_FRAMES = 73;
export const MIN_PLAYBACK_FPS = 4;
export const MAX_PLAYBACK_FPS = 12;
export const DEFAULT_PLAYBACK_FPS = 8;
/**
 * Rendered frame sizes for playback. Each frame is a full render, so this trades preparation time
 * and memory against sharpness: 960 prepares about a third faster than 1280, 1600 about a third
 * slower. A whole sequence stays a few tens of megabytes at any of them.
 */
export const PLAYBACK_QUALITY_CHOICES = [960, 1280, 1600] as const;
export type PlaybackQuality = (typeof PLAYBACK_QUALITY_CHOICES)[number];
export const DEFAULT_PLAYBACK_QUALITY: PlaybackQuality = 1280;
export const MAX_CUSTOM_RANGE_MS = 12 * 60 * 60 * 1000;
export const MIN_CUSTOM_RANGE_MS = 1 * 60 * 60 * 1000;
export const DAY_MAX_STEP = (24 * 60) / 10 - 1;

export const GIF_COLOR_CHOICES = [64, 128, 256] as const;
/** Final-frame pauses a GIF can end on, in ms. */
export const GIF_FINAL_PAUSE_CHOICES = [100, 500, 1000, 2000] as const;

export const HD_PRESET_SLIDER_VALUES: Record<Exclude<HdEnhancementPreset, 'custom'>, {
  highlightProtection: number;
  localContrast: number;
  noiseReduction: number;
  radius: number;
  saturationAdjust: number;
  shadowProtection: number;
  sharpen: number;
  strength: number;
}> = {
  natural: {
    highlightProtection: 0.38,
    localContrast: 0.18,
    noiseReduction: 0.18,
    radius: 1.2,
    saturationAdjust: 4,
    shadowProtection: 0.28,
    sharpen: 0.28,
    strength: 0.28,
  },
  balanced: {
    highlightProtection: 0.3,
    localContrast: 0.25,
    noiseReduction: 0.1,
    radius: 1.4,
    saturationAdjust: 8,
    shadowProtection: 0.2,
    sharpen: 0.4,
    strength: 0.35,
  },
  punchy: {
    highlightProtection: 0.2,
    localContrast: 0.42,
    noiseReduction: 0.08,
    radius: 1.65,
    saturationAdjust: 16,
    shadowProtection: 0.16,
    sharpen: 0.62,
    strength: 0.52,
  },
  analyze: {
    highlightProtection: 0.15,
    localContrast: 0.5,
    noiseReduction: 0.06,
    radius: 1.85,
    saturationAdjust: 2,
    shadowProtection: 0.1,
    sharpen: 0.72,
    strength: 0.62,
  },
};
