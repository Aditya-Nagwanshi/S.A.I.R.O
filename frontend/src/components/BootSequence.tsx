import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';

interface BootSequenceProps {
  onComplete: () => void;
}

const STEPS = [
  'SUBSTRATE CALIBRATION',
  'SECURE RELAY HANDSHAKE',
  'NATIVE AUDIO CHANNEL',
  'HUD PROJECTION ONLINE',
];

export function BootSequence({ onComplete }: BootSequenceProps) {
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState(0);
  const completeRef = useRef(onComplete);
  const doneRef = useRef(false);

  useEffect(() => {
    completeRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    document.getElementById('boot')?.remove();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 450 : 2000;
    const started = performance.now();
    let frame = 0;

    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      window.setTimeout(() => completeRef.current(), reduced ? 80 : 260);
    };

    const tick = () => {
      const ratio = Math.min(1, (performance.now() - started) / duration);
      setProgress(ratio);
      setStep(Math.min(STEPS.length - 1, Math.floor(ratio * STEPS.length)));
      if (ratio < 1) {
        frame = window.requestAnimationFrame(tick);
      } else {
        finish();
      }
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const skip = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    completeRef.current();
  };

  return (
    <motion.div
      className="boot"
      role="status"
      aria-label="S.A.I.R.O. initialising"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, filter: 'blur(8px)' }}
      transition={{ duration: 0.6, ease: 'easeInOut' }}
      onClick={skip}
    >
      <div className="boot__grid" aria-hidden="true" />
      <div className="boot__scan" aria-hidden="true" />
      <div className="boot__frame" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>

      <div className="boot__content">
        <div className="boot__sigil" aria-hidden="true">
          <span className="boot__orbit boot__orbit--a" />
          <span className="boot__orbit boot__orbit--b" />
          <span className="boot__core" />
        </div>

        <h1 className="boot__wordmark">
          S<span>.</span>A<span>.</span>I<span>.</span>R<span>.</span>O<span>.</span>
        </h1>
        <p className="boot__tagline">SENTIENT ARTIFICIAL INTELLIGENCE FOR REASONING &amp; OPERATIONS</p>

        <div className="boot__track" aria-hidden="true">
          <span className="boot__fill" style={{ transform: `scaleX(${Math.max(0.02, progress)})` }} />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((tick) => (
            <i key={tick} data-passed={tick / 7 <= progress} />
          ))}
        </div>

        <ul className="boot__steps">
          {STEPS.map((label, index) => (
            <li key={label} data-state={index < step ? 'done' : index === step ? 'active' : 'pending'}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              {label}
              <em>{index < step ? 'OK' : index === step ? '···' : '--'}</em>
            </li>
          ))}
        </ul>

        <div className="boot__foot">
          <span>GEMINI LIVE · HOLOGRAPHIC INTERFACE</span>
          <span>CLICK TO SKIP</span>
        </div>
      </div>
    </motion.div>
  );
}
