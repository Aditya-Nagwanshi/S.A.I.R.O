/* eslint-disable react-hooks/immutability -- React Three Fiber mutates scene objects, uniforms and the camera inside useFrame by design; this is its documented imperative model. */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { audioEngine } from '../../services/audioEngine';
import type { AccentDefinition, Phase, ResolvedQuality } from '../../types';
import { qualityProfile } from '../../utils/quality';
import {
  createArcGeometry,
  createDashedRingGeometry,
  createDustGeometry,
  createLinkGeometry,
  createParticleGeometry,
} from './geometry';
import { buildCorePalette } from './palette';
import {
  FLOOR_FRAGMENT,
  FLOOR_VERTEX,
  GLOW_FRAGMENT,
  GLOW_VERTEX,
  LINE_FRAGMENT,
  LINE_VERTEX,
  NUCLEUS_FRAGMENT,
  NUCLEUS_VERTEX,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX,
  RING_FRAGMENT,
  RING_VERTEX,
  SHAFT_FRAGMENT,
  SHAFT_VERTEX,
  SHELL_FRAGMENT,
  SHELL_VERTEX,
  WAVE_FRAGMENT,
  WAVE_VERTEX,
} from './shaders';

export interface CoreSceneProps {
  phase: Phase;
  accent: AccentDefinition;
  quality: ResolvedQuality;
  reducedMotion: boolean;
}

interface CoreUniforms {
  uTime: { value: number };
  uLevel: { value: number };
  uBass: { value: number };
  uMid: { value: number };
  uIntensity: { value: number };
  uOpacity: { value: number };
  uCamDist: { value: number };
  uPixelRatio: { value: number };
  uColorA: { value: THREE.Color };
  uColorB: { value: THREE.Color };
  uColorC: { value: THREE.Color };
}

const ADDITIVE = THREE.AdditiveBlending;

function useDisposable<T extends { dispose: () => void }>(factory: () => T, deps: unknown[]): T {
  // Generic memo helper: callers own the dependency array and disposal contract.
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  const value = useMemo(factory, deps);
  useEffect(() => () => value.dispose(), [value]);
  return value;
}

/**
 * Solid plasma orb. Opaque on purpose: it writes depth, so every ring, shell
 * and particle on the far side is genuinely occluded by it. That single choice
 * is what removes the flat-disc read more than any amount of added glow.
 */
function PlasmaCore({ shared, segments }: { shared: CoreUniforms; segments: number }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(
    () => ({
      uTime: shared.uTime,
      uLevel: shared.uLevel,
      uColorA: shared.uColorA,
      uColorB: shared.uColorB,
      uColorC: shared.uColorC,
    }),
    [shared],
  );

  useFrame(() => {
    if (!meshRef.current) return;
    const pulse =
      1 + shared.uLevel.value * 0.12 + Math.sin(shared.uTime.value * 2.1) * 0.008;
    meshRef.current.scale.setScalar(pulse);
  });

  return (
    <mesh ref={meshRef} renderOrder={0}>
      <sphereGeometry args={[0.57, segments, Math.round(segments * 0.75)]} />
      <shaderMaterial
        vertexShader={NUCLEUS_VERTEX}
        fragmentShader={NUCLEUS_FRAGMENT}
        uniforms={uniforms}
        toneMapped={false}
      />
    </mesh>
  );
}

/** Camera-facing soft halo; a cheap stand-in for a bloom pass. */
function GlowHalo({
  shared,
  size,
  opacity,
}: {
  shared: CoreUniforms;
  size: number;
  opacity: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(
    () => ({
      uTime: shared.uTime,
      uColorA: shared.uColorA,
      uColorC: shared.uColorC,
      uOpacity: { value: opacity },
    }),
    [shared, opacity],
  );

  useFrame(({ camera }) => {
    if (!meshRef.current) return;
    meshRef.current.quaternion.copy(camera.quaternion);
  });

  return (
    <mesh ref={meshRef} renderOrder={5}>
      <planeGeometry args={[size, size]} />
      <shaderMaterial
        vertexShader={GLOW_VERTEX}
        fragmentShader={GLOW_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        depthTest={false}
        blending={ADDITIVE}
      />
    </mesh>
  );
}

/** Filament containment shell: bright silhouette, glassy and mostly empty body. */
function FilamentShell({
  shared,
  radius,
  detail,
  opacity,
  rotation,
  spin,
}: {
  shared: CoreUniforms;
  radius: number;
  detail: number;
  opacity: number;
  rotation: [number, number, number];
  spin: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const geometry = useDisposable(() => new THREE.IcosahedronGeometry(radius, detail), [radius, detail]);
  const uniforms = useMemo(
    () => ({
      uTime: shared.uTime,
      uLevel: shared.uLevel,
      uOpacity: { value: opacity },
      uColorA: shared.uColorA,
      uColorB: shared.uColorB,
      uColorC: shared.uColorC,
    }),
    [shared, opacity],
  );

  useFrame((_, delta) => {
    if (!meshRef.current) return;
    const dt = Math.min(delta, 0.05);
    meshRef.current.rotation.y += dt * spin;
    meshRef.current.rotation.x += dt * spin * 0.28;
  });

  return (
    <mesh ref={meshRef} geometry={geometry} rotation={rotation} renderOrder={2}>
      <shaderMaterial
        vertexShader={SHELL_VERTEX}
        fragmentShader={SHELL_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={ADDITIVE}
      />
    </mesh>
  );
}

function ParticleField({
  shared,
  count,
  size,
}: {
  shared: CoreUniforms;
  count: number;
  size: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const geometry = useDisposable(() => createParticleGeometry(count), [count]);
  const uniforms = useMemo(
    () => ({
      uTime: shared.uTime,
      uLevel: shared.uLevel,
      uBass: shared.uBass,
      uIntensity: shared.uIntensity,
      uPixelRatio: shared.uPixelRatio,
      uColorA: shared.uColorA,
      uColorB: shared.uColorB,
      uSize: { value: size },
    }),
    [shared, size],
  );

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const dt = Math.min(delta, 0.05);
    groupRef.current.rotation.y += dt * 0.026;
    groupRef.current.rotation.z = Math.sin(shared.uTime.value * 0.11) * 0.09;
  });

  return (
    <group ref={groupRef}>
      <points geometry={geometry} frustumCulled={false} renderOrder={3}>
        <shaderMaterial
          vertexShader={PARTICLE_VERTEX}
          fragmentShader={PARTICLE_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          blending={ADDITIVE}
        />
      </points>
    </group>
  );
}

function NetworkLinks({
  shared,
  seeds,
  opacity,
}: {
  shared: CoreUniforms;
  seeds: number;
  opacity: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const geometry = useDisposable(() => createLinkGeometry(seeds, 1.86, 0.98), [seeds]);
  const uniforms = useMemo(
    () => ({ ...shared, uRingOpacity: { value: opacity } }),
    [shared, opacity],
  );

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const dt = Math.min(delta, 0.05);
    groupRef.current.rotation.y -= dt * 0.034;
    groupRef.current.rotation.x = Math.sin(shared.uTime.value * 0.14) * 0.14;
  });

  return (
    <group ref={groupRef}>
      <lineSegments geometry={geometry} renderOrder={1}>
        <shaderMaterial
          vertexShader={LINE_VERTEX}
          fragmentShader={LINE_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          blending={ADDITIVE}
        />
      </lineSegments>
    </group>
  );
}

function LineRing({
  shared,
  geometry,
  opacity,
  rotation,
  spin,
}: {
  shared: CoreUniforms;
  geometry: THREE.BufferGeometry;
  opacity: number;
  rotation?: [number, number, number];
  spin?: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const uniforms = useMemo(
    () => ({ ...shared, uRingOpacity: { value: opacity } }),
    [shared, opacity],
  );

  useFrame((_, delta) => {
    if (!groupRef.current || !spin) return;
    groupRef.current.rotation.z += Math.min(delta, 0.05) * spin;
  });

  return (
    <group ref={groupRef} rotation={rotation}>
      <lineSegments geometry={geometry} renderOrder={2}>
        <shaderMaterial
          vertexShader={LINE_VERTEX}
          fragmentShader={LINE_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          blending={ADDITIVE}
        />
      </lineSegments>
    </group>
  );
}

interface RingSpec {
  radius: number;
  tube: number;
  segments: number;
  speed: number;
  opacity: number;
  rotation: [number, number, number];
  phase: number;
  wobble: number;
}

const RING_SPECS: RingSpec[] = [
  { radius: 1.96, tube: 0.019, segments: 76, speed: 0.11, opacity: 0.9, rotation: [1.24, 0.18, 0.08], phase: 0.1, wobble: 0.05 },
  { radius: 2.3, tube: 0.014, segments: 96, speed: -0.08, opacity: 0.66, rotation: [-0.92, -0.42, 0.52], phase: 0.55, wobble: -0.04 },
  { radius: 2.64, tube: 0.011, segments: 120, speed: 0.06, opacity: 0.48, rotation: [0.34, 1.12, -0.3], phase: 0.82, wobble: 0.03 },
  { radius: 2.94, tube: 0.008, segments: 104, speed: -0.05, opacity: 0.3, rotation: [0.24, 0.58, 1.16], phase: 0.32, wobble: 0.04 },
];

/** A small bright node chased along the ring tube. */
function OrbitNode({
  shared,
  radius,
  speed,
  phase,
}: {
  shared: CoreUniforms;
  radius: number;
  speed: number;
  phase: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const angle = useRef(phase);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    angle.current = (angle.current + Math.min(delta, 0.05) * speed + 1) % 1;
    const a = angle.current * Math.PI * 2;
    groupRef.current.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    groupRef.current.scale.setScalar(0.85 + shared.uLevel.value * 0.75);
  });

  return (
    <group ref={groupRef}>
      <mesh renderOrder={4}>
        <sphereGeometry args={[0.085, 8, 8]} />
        <meshBasicMaterial
          color="#9BFAFF"
          transparent
          opacity={0.16}
          blending={ADDITIVE}
          depthWrite={false}
        />
      </mesh>
      <mesh renderOrder={4}>
        <sphereGeometry args={[0.026, 8, 8]} />
        <meshBasicMaterial color="#F2FFFF" transparent opacity={0.95} depthWrite={false} />
      </mesh>
    </group>
  );
}

function GyroRing({ shared, spec }: { shared: CoreUniforms; spec: RingSpec }) {
  const groupRef = useRef<THREE.Group>(null);
  const uniforms = useMemo(
    () => ({
      uTime: shared.uTime,
      uLevel: shared.uLevel,
      uIntensity: shared.uIntensity,
      uCamDist: shared.uCamDist,
      uColorA: shared.uColorA,
      uColorC: shared.uColorC,
      uOpacity: { value: spec.opacity },
      uSegments: { value: spec.segments },
      uHead: { value: spec.phase },
    }),
    [shared, spec],
  );

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    uniforms.uHead.value = (uniforms.uHead.value + dt * spec.speed + 1) % 1;
    if (!groupRef.current) return;
    groupRef.current.rotation.z += dt * spec.speed * 0.5;
    groupRef.current.rotation.x =
      spec.rotation[0] + Math.sin(shared.uTime.value * 0.16 + spec.phase * 6) * spec.wobble;
  });

  return (
    <group ref={groupRef} rotation={spec.rotation}>
      <mesh renderOrder={3}>
        <torusGeometry args={[spec.radius, spec.tube, 8, spec.segments * 3]} />
        <shaderMaterial
          vertexShader={RING_VERTEX}
          fragmentShader={RING_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          blending={ADDITIVE}
        />
      </mesh>
      <OrbitNode shared={shared} radius={spec.radius} speed={spec.speed} phase={spec.phase} />
    </group>
  );
}

function GyroRings({
  shared,
  arcSegments,
}: {
  shared: CoreUniforms;
  arcSegments: number;
}) {
  const dashed = useMemo(
    () => [
      { geometry: createDashedRingGeometry(2.13, 220, 0.5), opacity: 0.58, rotation: [1.42, 0.3, 0.2] as [number, number, number], spin: -0.05 },
      { geometry: createDashedRingGeometry(2.47, 200, 0.3), opacity: 0.38, rotation: [0.62, -1.06, 0.4] as [number, number, number], spin: 0.04 },
    ],
    [],
  );

  const arcs = useMemo(
    () => [
      { geometry: createArcGeometry(2.86, 0.35, 1.05, arcSegments), rotation: [1.32, -0.2, 0.15] as [number, number, number], opacity: 0.5 },
      { geometry: createArcGeometry(2.52, 3.4, 0.75, arcSegments), rotation: [-0.8, 0.9, 0.5] as [number, number, number], opacity: 0.38 },
      { geometry: createArcGeometry(3.02, 4.5, 0.52, arcSegments), rotation: [0.4, -1.1, -0.4] as [number, number, number], opacity: 0.3 },
    ],
    [arcSegments],
  );

  useEffect(
    () => () => {
      dashed.forEach((item) => item.geometry.dispose());
      arcs.forEach((item) => item.geometry.dispose());
    },
    [dashed, arcs],
  );

  return (
    <>
      {RING_SPECS.map((spec) => (
        <GyroRing key={`tube-${spec.radius}`} shared={shared} spec={spec} />
      ))}
      {dashed.map((item, index) => (
        <LineRing
          key={`dash-${index}`}
          shared={shared}
          geometry={item.geometry}
          opacity={item.opacity}
          rotation={item.rotation}
          spin={item.spin}
        />
      ))}
      {arcs.map((item, index) => (
        <LineRing
          key={`arc-${index}`}
          shared={shared}
          geometry={item.geometry}
          opacity={item.opacity}
          rotation={item.rotation}
        />
      ))}
    </>
  );
}

function TickRing({
  radius,
  count,
  color,
}: {
  radius: number;
  count: number;
  color: string;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2;
      dummy.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      dummy.rotation.set(0, 0, angle);
      const emphasis = index % 5 === 0 ? 1.8 : 1;
      dummy.scale.set(1, emphasis, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [radius, count]);

  return (
    <group rotation={[1.12, 0.46, 0.12]}>
      <instancedMesh ref={meshRef} args={[undefined, undefined, count]} renderOrder={2}>
        <boxGeometry args={[0.007, 0.072, 0.007]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.4}
          blending={ADDITIVE}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
}

/** Spherical shockwaves — volume rather than flat expanding discs. */
function EnergyWaves({
  shared,
  count,
  detail,
}: {
  shared: CoreUniforms;
  count: number;
  detail: number;
}) {
  const meshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const waves = useMemo(
    () =>
      Array.from({ length: count }, () => ({
        uTime: shared.uTime,
        uLevel: shared.uLevel,
        uColorA: shared.uColorA,
        uColorC: shared.uColorC,
        uOpacity: { value: 0.16 },
      })),
    [shared, count],
  );

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    meshRefs.current.forEach((mesh, index) => {
      if (!mesh) return;
      const life = ((clock.elapsedTime * (0.11 + index * 0.014) + index / count) % 1 + 1) % 1;
      mesh.scale.setScalar(0.62 + life * 3.4);
      mesh.rotation.y += dt * (index % 2 === 0 ? 0.16 : -0.12);
      const material = mesh.material as THREE.ShaderMaterial;
      if (material?.uniforms?.uOpacity) {
        material.uniforms.uOpacity.value = Math.pow(1 - life, 2.5) * 0.22;
      }
    });
  });

  return (
    <>
      {waves.map((uniforms, index) => (
        <mesh
          key={`wave-${index}`}
          ref={(element) => {
            meshRefs.current[index] = element;
          }}
          renderOrder={2}
        >
          <icosahedronGeometry args={[1, detail]} />
          <shaderMaterial
            vertexShader={WAVE_VERTEX}
            fragmentShader={WAVE_FRAGMENT}
            uniforms={uniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={ADDITIVE}
          />
        </mesh>
      ))}
    </>
  );
}

function WireCage({ color }: { color: string }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const geometry = useDisposable(() => new THREE.IcosahedronGeometry(1.82, 1), []);

  useFrame((_, delta) => {
    if (!meshRef.current) return;
    const dt = Math.min(delta, 0.05);
    meshRef.current.rotation.y -= dt * 0.05;
    meshRef.current.rotation.x += dt * 0.018;
  });

  return (
    <mesh ref={meshRef} geometry={geometry} renderOrder={1}>
      <meshBasicMaterial
        color={color}
        wireframe
        transparent
        opacity={0.07}
        blending={ADDITIVE}
        depthWrite={false}
      />
    </mesh>
  );
}

function Dust({
  count,
  color,
  reducedMotion,
}: {
  count: number;
  color: string;
  reducedMotion: boolean;
}) {
  const pointsRef = useRef<THREE.Points>(null);
  const geometry = useDisposable(() => createDustGeometry(count), [count]);

  useFrame((_, delta) => {
    if (!pointsRef.current) return;
    const dt = Math.min(delta, 0.05);
    pointsRef.current.rotation.y += dt * (reducedMotion ? 0.002 : 0.008);
    pointsRef.current.rotation.x = Math.sin(performance.now() * 0.00004) * 0.05;
  });

  return (
    <points ref={pointsRef} geometry={geometry} renderOrder={0}>
      <pointsMaterial
        color={color}
        size={0.032}
        sizeAttenuation
        transparent
        opacity={0.42}
        depthWrite={false}
        blending={ADDITIVE}
      />
    </points>
  );
}

function GridFloor({ shared }: { shared: CoreUniforms }) {
  const uniforms = useMemo(
    () => ({
      uTime: shared.uTime,
      uLevel: shared.uLevel,
      uIntensity: shared.uIntensity,
      uColorA: shared.uColorA,
      uColorB: shared.uColorB,
    }),
    [shared],
  );

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -3.15, 0]} renderOrder={0}>
      <planeGeometry args={[48, 48]} />
      <shaderMaterial
        vertexShader={FLOOR_VERTEX}
        fragmentShader={FLOOR_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function LightShaft({ shared }: { shared: CoreUniforms }) {
  const uniforms = useMemo(
    () => ({
      uTime: shared.uTime,
      uLevel: shared.uLevel,
      uColorA: shared.uColorA,
      uColorC: shared.uColorC,
    }),
    [shared],
  );

  return (
    <group position={[0, 1.4, -3.2]}>
      <mesh renderOrder={0}>
        <planeGeometry args={[4.6, 19]} />
        <shaderMaterial
          vertexShader={SHAFT_VERTEX}
          fragmentShader={SHAFT_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          blending={ADDITIVE}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh position={[0, 0, 0.35]} scale={[0.42, 1, 1]} renderOrder={0}>
        <planeGeometry args={[4.6, 19]} />
        <shaderMaterial
          vertexShader={SHAFT_VERTEX}
          fragmentShader={SHAFT_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          blending={ADDITIVE}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

export function CoreScene({ phase, accent, quality, reducedMotion }: CoreSceneProps) {
  const profile = useMemo(() => qualityProfile(quality), [quality]);
  const { camera, size, gl } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const scaleRef = useRef(1);
  const targetRef = useRef(new THREE.Vector3(0, 0.6, 8.4));

  const shared = useMemo<CoreUniforms>(
    () => ({
      uTime: { value: 0 },
      uLevel: { value: 0.3 },
      uBass: { value: 0 },
      uMid: { value: 0 },
      uIntensity: { value: 0.4 },
      uOpacity: { value: 1 },
      uCamDist: { value: 8.4 },
      uPixelRatio: { value: 1 },
      uColorA: { value: new THREE.Color(accent.three.a) },
      uColorB: { value: new THREE.Color(accent.three.b) },
      uColorC: { value: new THREE.Color(accent.three.c) },
    }),
    // The initial accent seeds the uniforms; subsequent changes blend via targets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const palette = useMemo(() => buildCorePalette(phase, accent), [phase, accent]);

  const shellDetail = quality === 'high' ? 4 : quality === 'low' ? 2 : 3;
  const waveDetail = quality === 'high' ? 3 : 2;
  const coreSegments = quality === 'high' ? 72 : quality === 'low' ? 36 : 56;
  const particleSize = quality === 'high' ? 0.082 : quality === 'low' ? 0.062 : 0.072;
  const signalColor =
    phase === 'error' || phase === 'reconnecting' ? '#FFB547' : accent.three.a;

  useLayoutEffect(() => {
    shared.uPixelRatio.value = gl.getPixelRatio();
  }, [gl, shared, size]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const levels = audioEngine.getLevels();
    const target = palette;
    const motion = reducedMotion ? 0.35 : 1;

    shared.uTime.value += dt * motion * (0.45 + target.spin * 0.5);

    const thinkingPulse = phase === 'thinking' ? Math.sin(state.clock.elapsedTime * 3.1) * 0.055 : 0;
    const desiredLevel =
      target.intensity + levels.rms * target.audioGain + thinkingPulse;
    shared.uLevel.value +=
      (Math.max(0.08, desiredLevel) - shared.uLevel.value) * Math.min(1, dt * 5.5);
    shared.uBass.value += (levels.bass - shared.uBass.value) * Math.min(1, dt * 4.5);
    shared.uMid.value += (levels.mid - shared.uMid.value) * Math.min(1, dt * 4.5);
    shared.uIntensity.value +=
      (target.intensity - shared.uIntensity.value) * Math.min(1, dt * 3);

    const blend = 1 - Math.exp(-dt * 3.2);
    shared.uColorA.value.lerp(target.a, blend);
    shared.uColorB.value.lerp(target.b, blend);
    shared.uColorC.value.lerp(target.c, blend);

    const aspect = size.width / Math.max(1, size.height);
    const targetScale = Math.min(1.02, Math.max(0.7, aspect * 0.95));
    scaleRef.current += (targetScale - scaleRef.current) * Math.min(1, dt * 3);
    if (rootRef.current) {
      rootRef.current.scale.setScalar(scaleRef.current);
      rootRef.current.rotation.y += dt * motion * (0.02 + target.spin * 0.03);
    }

    // Slow orbital camera drift plus pointer parallax. The changing angle is the
    // second big depth cue: rings visibly slide in front of and behind the core.
    const orbit = reducedMotion ? 0 : 1;
    const theta =
      Math.sin(state.clock.elapsedTime * 0.055) * 0.2 * orbit + state.pointer.x * 0.3 * orbit;
    const lift =
      0.15 +
      Math.sin(state.clock.elapsedTime * 0.043) * 0.055 * orbit +
      state.pointer.y * 0.14 * orbit;
    const distance = aspect < 0.82 ? 11.4 : aspect < 1.05 ? 10.2 : aspect < 1.4 ? 9.2 : 8.6;

    targetRef.current.set(
      Math.sin(theta) * distance * Math.cos(lift),
      Math.sin(lift) * distance,
      Math.cos(theta) * distance * Math.cos(lift),
    );
    camera.position.lerp(targetRef.current, 1 - Math.exp(-dt * 2.4));
    camera.lookAt(0, 0, 0);
    shared.uCamDist.value = camera.position.length();
  });

  return (
    <>
      <group ref={rootRef}>
        <PlasmaCore shared={shared} segments={coreSegments} />
        <GlowHalo
          shared={shared}
          size={3.2 + profile.bloomIntensity * 0.3}
          opacity={profile.bloom ? 0.52 + profile.bloomIntensity * 0.16 : 0.46}
        />
        <FilamentShell
          shared={shared}
          radius={1.52}
          detail={shellDetail}
          opacity={0.78}
          rotation={[0.2, 0.4, 0.1]}
          spin={0.028}
        />
        <ParticleField shared={shared} count={profile.particles} size={particleSize} />
        <NetworkLinks shared={shared} seeds={profile.links} opacity={0.34} />
        <GyroRings shared={shared} arcSegments={profile.segments * 3} />
        <EnergyWaves shared={shared} count={profile.arcs} detail={waveDetail} />
        <WireCage color={signalColor} />
        <TickRing radius={2.1} count={quality === 'low' ? 36 : 72} color={signalColor} />
      </group>
      <Dust count={profile.dust} color={accent.three.c} reducedMotion={reducedMotion} />
      <GridFloor shared={shared} />
      <LightShaft shared={shared} />
    </>
  );
}
