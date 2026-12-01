import * as THREE from 'three';

/** Deterministic PRNG so the core composition is stable across reloads. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function createParticleGeometry(count: number): THREE.BufferGeometry {
  const random = mulberry32(0x5a17c0);
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const scales = new Float32Array(count);
  const bands = new Float32Array(count);

  // Particles live on nested hollow shells with a sparse inner halo. A hollow
  // distribution is what lets the eye separate the near and far hemispheres;
  // a filled ball would project into an even disc.
  const shells = [1.16, 1.58, 2.02, 2.46, 2.88];

  for (let index = 0; index < count; index += 1) {
    const y = 1 - (index / Math.max(1, count - 1)) * 2;
    const radial = Math.sqrt(Math.max(0, 1 - y * y));
    // Spiral arms: a slow twist around the polar axis with a per-particle jitter.
    const swirl = Math.sin(y * 2.4 + index * 0.0015) * 0.55;
    const theta = index * GOLDEN_ANGLE + swirl + random() * 0.3;

    const roll = random();
    const radius =
      roll < 0.07
        ? 0.62 + random() * 0.38
        : shells[Math.min(shells.length - 1, Math.floor(random() * shells.length))] +
          (random() - 0.5) * 0.24;

    positions[index * 3] = Math.cos(theta) * radial * radius;
    positions[index * 3 + 1] = y * radius;
    positions[index * 3 + 2] = Math.sin(theta) * radial * radius;

    phases[index] = random();
    scales[index] = 0.32 + random() * 1.1;
    bands[index] = THREE.MathUtils.clamp((radius - 0.7) / 2.4, 0, 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  geometry.setAttribute('aBand', new THREE.BufferAttribute(bands, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

export function createLinkGeometry(
  seedCount: number,
  radius: number,
  maxDistance: number,
): THREE.BufferGeometry {
  const random = mulberry32(0x00d1a6);
  const points: THREE.Vector3[] = [];
  for (let index = 0; index < seedCount; index += 1) {
    const y = 1 - (index / Math.max(1, seedCount - 1)) * 2;
    const radial = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = index * GOLDEN_ANGLE + random() * 0.2;
    const scale = radius + (random() - 0.5) * 0.24;
    points.push(
      new THREE.Vector3(
        Math.cos(theta) * radial * scale,
        y * scale,
        Math.sin(theta) * radial * scale,
      ),
    );
  }

  const pairs: number[] = [];
  const seen = new Set<string>();
  points.forEach((point, index) => {
    const distances: Array<{ other: number; distance: number }> = [];
    points.forEach((other, otherIndex) => {
      if (otherIndex === index) return;
      distances.push({ other: otherIndex, distance: point.distanceTo(other) });
    });
    distances.sort((a, b) => a.distance - b.distance);
    for (const candidate of distances.slice(0, 3)) {
      if (candidate.distance > maxDistance) continue;
      const key =
        index < candidate.other
          ? `${index}:${candidate.other}`
          : `${candidate.other}:${index}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const a = points[index];
      const b = points[candidate.other];
      pairs.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(pairs), 3),
  );
  geometry.computeBoundingSphere();
  return geometry;
}

/** Dashed circle made of segment pairs, oriented in the XY plane. */
export function createDashedRingGeometry(
  radius: number,
  segments: number,
  fillRatio = 0.62,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const step = (Math.PI * 2) / segments;
  for (let index = 0; index < segments; index += 1) {
    const start = index * step;
    const end = start + step * fillRatio;
    positions.push(
      Math.cos(start) * radius,
      Math.sin(start) * radius,
      0,
      Math.cos(end) * radius,
      Math.sin(end) * radius,
      0,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3),
  );
  return geometry;
}

/** Partial orbital arc, also expressed as line segments. */
export function createArcGeometry(
  radius: number,
  startAngle: number,
  arcLength: number,
  segments = 48,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const step = arcLength / segments;
  for (let index = 0; index < segments; index += 1) {
    const a = startAngle + step * index;
    const b = a + step;
    positions.push(
      Math.cos(a) * radius,
      Math.sin(a) * radius,
      0,
      Math.cos(b) * radius,
      Math.sin(b) * radius,
      0,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3),
  );
  return geometry;
}

export function createDustGeometry(count: number): THREE.BufferGeometry {
  const random = mulberry32(0x9911ab);
  const positions = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) {
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    const radius = 4.2 + random() * 6.5;
    positions[index * 3] = Math.sin(phi) * Math.cos(theta) * radius;
    positions[index * 3 + 1] = (random() - 0.5) * 7.5;
    positions[index * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geometry;
}
