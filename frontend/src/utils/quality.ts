import type { GraphicsSetting, ResolvedQuality } from '../types';

export interface QualityProfile {
  quality: ResolvedQuality;
  particles: number;
  dust: number;
  links: number;
  arcs: number;
  segments: number;
  bloom: boolean;
  bloomIntensity: number;
  dpr: [number, number];
  antialias: boolean;
}

export function detectDeviceQuality(): ResolvedQuality {
  if (typeof navigator === 'undefined') return 'medium';
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 4;
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  if (coarse || cores <= 4 || memory <= 4) return 'low';
  if (cores <= 8 || memory <= 8) return 'medium';
  return 'high';
}

export function resolveQuality(
  setting: GraphicsSetting,
  reducedMotion: boolean,
): ResolvedQuality {
  if (reducedMotion) return 'low';
  if (setting === 'auto') return detectDeviceQuality();
  return setting;
}

export function qualityProfile(quality: ResolvedQuality): QualityProfile {
  switch (quality) {
    case 'low':
      return {
        quality,
        particles: 850,
        dust: 140,
        links: 42,
        arcs: 2,
        segments: 12,
        bloom: false,
        bloomIntensity: 0,
        dpr: [1, 1.25],
        antialias: false,
      };
    case 'high':
      return {
        quality,
        particles: 4200,
        dust: 700,
        links: 128,
        arcs: 4,
        segments: 18,
        bloom: true,
        bloomIntensity: 1.05,
        dpr: [1, 2],
        antialias: true,
      };
    case 'medium':
    default:
      return {
        quality: 'medium',
        particles: 2400,
        dust: 380,
        links: 84,
        arcs: 3,
        segments: 15,
        bloom: true,
        bloomIntensity: 0.72,
        dpr: [1, 1.6],
        antialias: false,
      };
  }
}
