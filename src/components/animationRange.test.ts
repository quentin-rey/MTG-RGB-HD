import { describe, expect, it } from 'vitest';

import { buildAnimationFrameTimes, normalizeCustomDaySteps } from './animationRange';

const LATEST = '2026-12-19T12:00';
const preset = (value: '3h' | '6h' | '12h') => ({ preset: value, customStart: '', customEnd: '' });
const custom = (start: string, end: string) => ({
  preset: 'custom' as const, customStart: `2026-12-19T${start}`, customEnd: `2026-12-19T${end}`,
});

describe('buildAnimationFrameTimes', () => {
  it('ends a preset on the time being viewed, not on the newest image', () => {
    const frames = buildAnimationFrameTimes(preset('3h'), '2026-12-10T06:00', LATEST, 73);
    expect(frames).toHaveLength(19);
    expect(frames[0]).toBe('2026-12-10T03:00');
    expect(frames.at(-1)).toBe('2026-12-10T06:00');
  });

  it('never goes past the newest image', () => {
    expect(buildAnimationFrameTimes(preset('3h'), '2026-12-19T15:00', LATEST, 73).at(-1)).toBe(LATEST);
    expect(() => buildAnimationFrameTimes(custom('10:00', '13:00'), LATEST, LATEST, 73))
      .toThrow('animation-custom-future-end');
  });

  it('keeps a custom range as picked, and refuses one it cannot render', () => {
    expect(buildAnimationFrameTimes(custom('08:00', '09:00'), LATEST, LATEST, 73)).toHaveLength(7);
    expect(() => buildAnimationFrameTimes(custom('08:00', '08:10'), LATEST, LATEST, 73))
      .toThrow('animation-custom-too-short');
    expect(() => buildAnimationFrameTimes(preset('3h'), LATEST, LATEST, 5)).toThrow('animation-max-export-frames');
  });
});

describe('normalizeCustomDaySteps', () => {
  it('orders the steps and keeps them at least an hour apart inside the day', () => {
    expect(normalizeCustomDaySteps(60, 40, 143)).toEqual({ start: 40, end: 60 });
    expect(normalizeCustomDaySteps(50, 50, 50)).toEqual({ start: 44, end: 50 });
  });
});
