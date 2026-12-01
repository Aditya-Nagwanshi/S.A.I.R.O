import { describe, expect, it } from 'vitest';
import {
  clamp,
  formatCount,
  formatDuration,
  formatLatency,
  ordinal,
} from './format';

describe('formatDuration', () => {
  it('formats minutes and seconds with zero padding', () => {
    expect(formatDuration(7)).toBe('0:07');
    expect(formatDuration(765)).toBe('12:45');
  });

  it('includes hours when present or requested', () => {
    expect(formatDuration(3729)).toBe('1:02:09');
    expect(formatDuration(45, true)).toBe('0:00:45');
  });

  it('clamps negative and non-finite input', () => {
    expect(formatDuration(-20)).toBe('0:00');
    expect(formatDuration(Number.NaN)).toBe('0:00');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('0:00');
  });
});

describe('ordinal', () => {
  it('uses the right suffix including the teen exceptions', () => {
    expect(ordinal(1)).toBe('1ST');
    expect(ordinal(2)).toBe('2ND');
    expect(ordinal(3)).toBe('3RD');
    expect(ordinal(4)).toBe('4TH');
    expect(ordinal(11)).toBe('11TH');
    expect(ordinal(12)).toBe('12TH');
    expect(ordinal(13)).toBe('13TH');
    expect(ordinal(21)).toBe('21ST');
    expect(ordinal(112)).toBe('112TH');
  });
});

describe('formatLatency', () => {
  it('renders dashes for missing or invalid values', () => {
    expect(formatLatency(null)).toBe('--');
    expect(formatLatency(Number.NaN)).toBe('--');
  });

  it('rounds milliseconds', () => {
    expect(formatLatency(42.6)).toBe('43 MS');
  });
});

describe('formatCount', () => {
  it('returns dashes for absent values', () => {
    expect(formatCount(null)).toBe('--');
    expect(formatCount(undefined)).toBe('--');
  });

  it('formats finite numbers', () => {
    expect(formatCount(1234)).toContain('1');
  });
});

describe('clamp', () => {
  it('bounds values to the inclusive range', () => {
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(2, 0, 1)).toBe(1);
    expect(clamp(0.4, 0, 1)).toBe(0.4);
  });
});
