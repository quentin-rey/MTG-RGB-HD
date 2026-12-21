import {
  DAY_MAX_STEP,
  MAX_CUSTOM_RANGE_MS,
  MIN_CUSTOM_RANGE_MS,
  TEN_MINUTES_MS,
} from './animationSettings';
import type { AnimationPreset } from './shareSnapshot';

export const CUSTOM_MIN_RANGE_STEPS = MIN_CUSTOM_RANGE_MS / TEN_MINUTES_MS;
export const CUSTOM_MAX_RANGE_STEPS = MAX_CUSTOM_RANGE_MS / TEN_MINUTES_MS;

export type AnimationRangeSpec = { preset: AnimationPreset; customStart: string; customEnd: string };

export function toUtcInputValue(date: Date): string {
  return date.toISOString().slice(0, 16);
}

export function parseUtcInputValue(value: string): Date | null {
  if (!value) return null;
  const date = new Date(`${value}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function roundDownToTenMinutes(date: Date): Date {
  return new Date(Math.floor(date.getTime() / TEN_MINUTES_MS) * TEN_MINUTES_MS);
}

function roundUpToTenMinutes(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / TEN_MINUTES_MS) * TEN_MINUTES_MS);
}

export function toTimePartFromStep(step: number): string {
  const safeStep = Math.max(0, Math.min(DAY_MAX_STEP, Math.round(step)));
  const totalMinutes = safeStep * 10;
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getStepFromUtcValue(utcValue: string): number {
  const parsed = parseUtcInputValue(utcValue);
  if (!parsed) return 0;
  return Math.max(0, Math.min(DAY_MAX_STEP, Math.floor((parsed.getUTCHours() * 60 + parsed.getUTCMinutes()) / 10)));
}

export function getLatestAllowedStepForDate(datePart: string, latestUtcValue: string): number {
  const latestDatePart = latestUtcValue.split('T')[0];
  if (datePart < latestDatePart) {
    return DAY_MAX_STEP;
  }
  if (datePart > latestDatePart) {
    return 0;
  }
  return getStepFromUtcValue(latestUtcValue);
}

export function normalizeCustomDaySteps(startStep: number, endStep: number, dayMaxStep: number): { start: number; end: number } {
  const safeDayMax = Math.max(0, Math.min(DAY_MAX_STEP, dayMaxStep));
  let start = Math.max(0, Math.min(safeDayMax, Math.round(startStep)));
  let end = Math.max(0, Math.min(safeDayMax, Math.round(endStep)));

  if (end < start) {
    const tmp = start;
    start = end;
    end = tmp;
  }

  const minSpan = Math.max(1, Math.min(CUSTOM_MIN_RANGE_STEPS, safeDayMax));
  const maxSpan = Math.max(minSpan, Math.min(CUSTOM_MAX_RANGE_STEPS, safeDayMax));
  let span = end - start;

  if (span < minSpan) {
    end = Math.min(safeDayMax, start + minSpan);
    span = end - start;
    if (span < minSpan) {
      start = Math.max(0, end - minSpan);
    }
  }

  if (end - start > maxSpan) {
    end = start + maxSpan;
    if (end > safeDayMax) {
      end = safeDayMax;
      start = Math.max(0, end - maxSpan);
    }
  }

  return { start, end };
}

/**
 * The ten-minute steps of a range, oldest first. Throws an `Error` whose message is one of the
 * codes `usePlayback` turns into a text for the user.
 */
export function buildAnimationFrameTimes(
  spec: AnimationRangeSpec,
  currentTime: string,
  latestAvailableTime: string,
  maxFrames: number,
): string[] {
  // The verified `latestAvailableTime`, not the raw now−20min heuristic (issue #59, a residue of
  // #55). The heuristic's fixed buffer is regularly shorter than a layer's real publishing lag,
  // so bounding the range with it puts the last frames on slots some layer has no image for —
  // and GeoServer answers those by silently serving a neighbouring frame instead of erroring.
  // The exported animation then ends on frames where one layer is frozen while the others keep
  // moving, with nothing to indicate it.
  const latestAvailable = parseUtcInputValue(latestAvailableTime);
  if (!latestAvailable) {
    throw new Error('No latest time available');
  }

  let startDate: Date;
  let endDate: Date;
  if (spec.preset === 'custom') {
    const parsedStart = parseUtcInputValue(spec.customStart);
    const parsedEnd = parseUtcInputValue(spec.customEnd);
    if (!parsedStart || !parsedEnd) {
      throw new Error('animation-range-invalid');
    }
    if (parsedEnd > latestAvailable) {
      throw new Error('animation-custom-future-end');
    }
    const customDuration = parsedEnd.getTime() - parsedStart.getTime();
    if (customDuration < MIN_CUSTOM_RANGE_MS) {
      throw new Error('animation-custom-too-short');
    }
    if (customDuration > MAX_CUSTOM_RANGE_MS) {
      throw new Error('animation-custom-too-long');
    }
    startDate = parsedStart;
    endDate = parsedEnd;
  } else {
    // Anchored to the time being viewed, not to the newest image. "Dernières 3h" while you are
    // looking at a past date means the three hours leading up to *that* moment — anchoring to
    // the latest image instead silently exported a completely different day, with nothing in
    // the UI to say so. Still clamped to the latest available, so at the live edge (where
    // currentTime is the latest slot) the behaviour is unchanged.
    const durationHours = spec.preset === '3h' ? 3 : spec.preset === '6h' ? 6 : 12;
    const viewedTime = parseUtcInputValue(currentTime);
    endDate = viewedTime && viewedTime < latestAvailable ? viewedTime : latestAvailable;
    startDate = new Date(endDate.getTime() - durationHours * 60 * 60 * 1000);
  }

  if (startDate > endDate) {
    throw new Error('animation-range-invalid');
  }

  const clampedEnd = new Date(Math.min(endDate.getTime(), latestAvailable.getTime()));
  const roundedStart = roundUpToTenMinutes(startDate);
  const roundedEnd = roundDownToTenMinutes(clampedEnd);
  if (roundedStart > roundedEnd) {
    throw new Error('animation-range-invalid');
  }

  const frames: string[] = [];
  for (let ts = roundedStart.getTime(); ts <= roundedEnd.getTime(); ts += TEN_MINUTES_MS) {
    frames.push(toUtcInputValue(new Date(ts)));
    if (frames.length > maxFrames) {
      throw new Error('animation-max-export-frames');
    }
  }

  if (frames.length < 2) {
    throw new Error('animation-export-too-few-frames');
  }

  return frames;
}
