import { Canvas } from '@react-three/fiber';
import { useMemo } from 'react';
import { qualityProfile } from '../../utils/quality';
import { CoreScene, type CoreSceneProps } from './CoreScene';

/**
 * The WebGL layer is isolated and lazy-loaded so the HUD paints immediately and
 * low-power devices can degrade without blocking the interface.
 */
export default function CoreCanvas(props: CoreSceneProps) {
  const profile = useMemo(() => qualityProfile(props.quality), [props.quality]);

  return (
    <Canvas
      dpr={profile.dpr}
      frameloop="always"
      gl={{
        alpha: true,
        antialias: profile.antialias,
        powerPreference: 'high-performance',
        stencil: false,
        depth: true,
      }}
      camera={{ position: [0, 0.28, 8.2], fov: 42, near: 0.1, far: 80 }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
      }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <CoreScene {...props} />
    </Canvas>
  );
}
