import { describe, expect, it } from 'vitest';
import { qualityProfile, resolveQuality } from './quality';

describe('resolveQuality', () => {
  it('forces low quality when reduced motion is requested', () => {
    expect(resolveQuality('high', true)).toBe('low');
    expect(resolveQuality('auto', true)).toBe('low');
  });

  it('passes through explicit settings', () => {
    expect(resolveQuality('low', false)).toBe('low');
    expect(resolveQuality('medium', false)).toBe('medium');
    expect(resolveQuality('high', false)).toBe('high');
  });

  it('resolves auto using the detected device tier', () => {
    expect(['low', 'medium', 'high']).toContain(resolveQuality('auto', false));
  });
});

describe('qualityProfile', () => {
  it('scales scene budgets by tier', () => {
    const low = qualityProfile('low');
    const medium = qualityProfile('medium');
    const high = qualityProfile('high');

    expect(low.particles).toBeLessThan(medium.particles);
    expect(medium.particles).toBeLessThan(high.particles);
    expect(low.links).toBeLessThan(high.links);
    expect(low.dpr[1]).toBeLessThanOrEqual(medium.dpr[1]);
    expect(high.antialias).toBe(true);
    expect(low.antialias).toBe(false);
  });

  it('turns bloom off on the low tier', () => {
    expect(qualityProfile('low').bloom).toBe(false);
    expect(qualityProfile('medium').bloom).toBe(true);
    expect(qualityProfile('high').bloom).toBe(true);
  });
});
