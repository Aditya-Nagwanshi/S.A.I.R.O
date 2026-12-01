import { Suspense, lazy } from 'react';
import type { CoreSceneProps } from './core/CoreScene';

const CoreCanvas = lazy(() => import('./core/CoreCanvas'));

function CoreFallback() {
  return (
    <div className="core-fallback" aria-hidden="true">
      <div className="core-fallback__ring core-fallback__ring--a" />
      <div className="core-fallback__ring core-fallback__ring--b" />
      <div className="core-fallback__ring core-fallback__ring--c" />
      <div className="core-fallback__nucleus" />
      <p>CALIBRATING HOLOGRAPHIC SUBSTRATE</p>
    </div>
  );
}

interface CoreStageProps extends CoreSceneProps {
  active: boolean;
}

export function CoreStage({ active, ...scene }: CoreStageProps) {
  return (
    <div className="core-stage" data-phase={scene.phase} data-active={active}>
      <div className="core-stage__aura" />
      <div className="core-stage__aura core-stage__aura--tight" />
      <Suspense fallback={<CoreFallback />}>
        <CoreCanvas {...scene} />
      </Suspense>
      <div className="core-stage__scanlines" />
      <div className="core-stage__grain" />
      <div className="core-stage__vignette" />
      <span className="core-stage__bracket core-stage__bracket--tl" />
      <span className="core-stage__bracket core-stage__bracket--tr" />
      <span className="core-stage__bracket core-stage__bracket--bl" />
      <span className="core-stage__bracket core-stage__bracket--br" />
    </div>
  );
}
