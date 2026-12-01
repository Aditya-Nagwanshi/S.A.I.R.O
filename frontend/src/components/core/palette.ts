import * as THREE from 'three';
import type { AccentDefinition, Phase } from '../../types';

export interface CorePalette {
  a: THREE.Color;
  b: THREE.Color;
  c: THREE.Color;
  intensity: number;
  audioGain: number;
  spin: number;
  bloom: number;
  exposure: number;
  emissive: number;
}

const AMBER = new THREE.Color('#FFB547');
const ORANGE = new THREE.Color('#FF7A18');
const ICE = new THREE.Color('#FFE9B0');
const WHITE = new THREE.Color('#F4FDFF');

/**
 * Maps the conversation phase onto the core's colour and energy signature.
 * Accent themes alter the "healthy" spectrum; faults always read amber so the
 * state is legible even for colour-blind users relying on luminance.
 */
export function buildCorePalette(phase: Phase, accent: AccentDefinition): CorePalette {
  const a = new THREE.Color(accent.three.a);
  const b = new THREE.Color(accent.three.b);
  const c = new THREE.Color(accent.three.c);

  switch (phase) {
    case 'boot':
      return { a: b.clone(), b: a.clone(), c: c.clone(), intensity: 0.32, audioGain: 0, spin: 0.7, bloom: 0.6, exposure: 1.0, emissive: 0.0 };
    case 'connecting':
      return { a: b.clone(), b: c.clone(), c: a.clone(), intensity: 0.62, audioGain: 0.3, spin: 1.6, bloom: 0.85, exposure: 1.1, emissive: 0.15 };
    case 'listening':
      return { a: a.clone(), b: b.clone(), c: c.clone(), intensity: 0.72, audioGain: 1.15, spin: 0.9, bloom: 0.9, exposure: 1.15, emissive: 0.1 };
    case 'thinking':
      return {
        a: c.clone().lerp(WHITE, 0.35),
        b: a.clone(),
        c: WHITE.clone(),
        intensity: 1.05,
        audioGain: 0.2,
        spin: 2.4,
        bloom: 1.3,
        exposure: 1.3,
        emissive: 0.55,
      };
    case 'speaking':
      return {
        a: a.clone().lerp(WHITE, 0.2),
        b: b.clone(),
        c: WHITE.clone(),
        intensity: 1.08,
        audioGain: 1.5,
        spin: 1.5,
        bloom: 1.25,
        exposure: 1.25,
        emissive: 0.45,
      };
    case 'reconnecting':
      return {
        a: AMBER.clone(),
        b: ORANGE.clone(),
        c: ICE.clone(),
        intensity: 0.6,
        audioGain: 0.15,
        spin: 1.9,
        bloom: 0.75,
        exposure: 1.1,
        emissive: 0.2,
      };
    case 'error':
      return {
        a: AMBER.clone(),
        b: ORANGE.clone(),
        c: ICE.clone(),
        intensity: 0.68,
        audioGain: 0.1,
        spin: 1.1,
        bloom: 0.8,
        exposure: 1.1,
        emissive: 0.3,
      };
    case 'idle':
    default:
      return { a: a.clone(), b: b.clone(), c: c.clone(), intensity: 0.48, audioGain: 0.28, spin: 0.55, bloom: 0.7, exposure: 1.1, emissive: 0.0 };
  }
}
