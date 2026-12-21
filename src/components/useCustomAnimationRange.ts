import { useEffect, useState } from 'react';

import {
  CUSTOM_MAX_RANGE_STEPS,
  CUSTOM_MIN_RANGE_STEPS,
  getLatestAllowedStepForDate,
  normalizeCustomDaySteps,
  toTimePartFromStep,
} from './animationRange';

type CustomAnimationRange = {
  date: string;
  startStep: number;
  endStep: number;
  dayMaxStep: number;
  start: string;
  end: string;
  setDate: (nextDate: string) => void;
  setStartStep: (step: number) => void;
  setEndStep: (step: number) => void;
  seed: (nextDate: string, nextStartStep: number, nextEndStep: number) => void;
};

/**
 * One custom animation range: a UTC day plus a start and end ten-minute step inside it, kept
 * normalised (ordered, at least one hour, at most twelve, never past the latest available image).
 */
export function useCustomAnimationRange(options: {
  initialDate: string;
  initialStartStep: number;
  initialEndStep: number;
  latestAvailableTime: string;
  latestAvailableDatePart: string;
}): CustomAnimationRange {
  const { latestAvailableTime, latestAvailableDatePart } = options;
  const [date, setDateState] = useState(options.initialDate);
  const [startStep, setStartStep] = useState(options.initialStartStep);
  const [endStep, setEndStep] = useState(options.initialEndStep);

  const dayMaxStep = getLatestAllowedStepForDate(date, latestAvailableTime);

  // Writes back the very state the user edits, on purpose: the ceiling moves as new imagery is
  // published, so a range that was valid when picked can stop being valid without anyone touching
  // it. Deriving it during render would leave the sliders showing a value the range no longer has.
  useEffect(() => {
    const normalized = normalizeCustomDaySteps(startStep, endStep, dayMaxStep);
    // oxlint-disable-next-line react/set-state-in-effect
    if (normalized.start !== startStep) setStartStep(normalized.start);
    // oxlint-disable-next-line react/set-state-in-effect
    if (normalized.end !== endStep) setEndStep(normalized.end);
  }, [date, dayMaxStep, endStep, startStep]);

  return {
    date,
    startStep,
    endStep,
    dayMaxStep,
    start: `${date}T${toTimePartFromStep(startStep)}`,
    end: `${date}T${toTimePartFromStep(endStep)}`,
    setDate: (nextDate: string) => {
      setDateState(nextDate > latestAvailableDatePart ? latestAvailableDatePart : nextDate);
    },
    setStartStep: (step: number) => {
      const minSpan = Math.max(1, Math.min(CUSTOM_MIN_RANGE_STEPS, dayMaxStep));
      const maxSpan = Math.max(minSpan, Math.min(CUSTOM_MAX_RANGE_STEPS, dayMaxStep));
      const minStart = Math.max(0, endStep - maxSpan);
      const maxStart = Math.max(0, endStep - minSpan);
      setStartStep(Math.max(minStart, Math.min(maxStart, Math.round(step))));
    },
    setEndStep: (step: number) => {
      const minSpan = Math.max(1, Math.min(CUSTOM_MIN_RANGE_STEPS, dayMaxStep));
      const maxSpan = Math.max(minSpan, Math.min(CUSTOM_MAX_RANGE_STEPS, dayMaxStep));
      const minEnd = Math.min(dayMaxStep, startStep + minSpan);
      const maxEnd = Math.min(dayMaxStep, startStep + maxSpan);
      setEndStep(Math.max(minEnd, Math.min(maxEnd, Math.round(step))));
    },
    seed: (nextDate: string, nextStartStep: number, nextEndStep: number) => {
      setDateState(nextDate);
      setStartStep(nextStartStep);
      setEndStep(nextEndStep);
    },
  };
}
