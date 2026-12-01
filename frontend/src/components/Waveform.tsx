import { useEffect, useRef } from 'react';
import { audioEngine } from '../services/audioEngine';

interface WaveformProps {
  active: boolean;
  className?: string;
}

/**
 * Canvas oscilloscope driven directly by the AudioEngine analyser. It never
 * triggers React renders; all painting happens inside requestAnimationFrame.
 */
export function Waveform({ active, className = '' }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<number | null>(null);
  const dataRef = useRef<Uint8Array>(new Uint8Array(1024));
  const activeRef = useRef(active);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * ratio));
      canvas.height = Math.max(1, Math.floor(rect.height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let time = 0;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      context.clearRect(0, 0, width, height);

      const accent = getComputedStyle(document.documentElement)
        .getPropertyValue('--accent')
        .trim() || '#00E5FF';

      context.strokeStyle = 'rgba(125, 211, 252, 0.14)';
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(0, height / 2 + 0.5);
      context.lineTo(width, height / 2 + 0.5);
      context.stroke();

      const data = dataRef.current;
      const available = audioEngine.getWaveform(data);
      if (data.length < 512) dataRef.current = new Uint8Array(1024);
      const samples = dataRef.current;
      time += 0.016;

      const bars = Math.max(32, Math.floor(width / 4.5));
      const barWidth = width / bars;
      context.fillStyle = accent;
      context.shadowColor = accent;
      context.shadowBlur = activeRef.current ? 9 : 3;

      for (let index = 0; index < bars; index += 1) {
        let amplitude: number;
        if (available && activeRef.current) {
          const sampleIndex = Math.floor((index / bars) * samples.length);
          amplitude = Math.abs(samples[sampleIndex] - 128) / 128;
        } else if (!activeRef.current) {
          amplitude =
            0.06 +
            0.025 * Math.sin(index * 0.42 + time * 1.1) +
            0.012 * Math.sin(index * 0.17 - time * 0.7);
        } else {
          amplitude = 0.02;
        }
        const eased = Math.pow(amplitude, 0.72);
        const barHeight = Math.max(1, eased * (height * 0.92));
        const x = index * barWidth;
        context.globalAlpha = 0.24 + eased * 0.76;
        context.fillRect(x + barWidth * 0.18, height / 2 - barHeight / 2, barWidth * 0.64, barHeight);
      }

      context.globalAlpha = 1;
      context.shadowBlur = 0;
      context.fillStyle = 'rgba(244, 253, 255, 0.45)';
      context.fillRect(width - 2, 0, 2, height);

      frameRef.current = window.requestAnimationFrame(draw);
    };

    frameRef.current = window.requestAnimationFrame(draw);
    return () => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      observer.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={`waveform ${className}`}
      aria-hidden="true"
    />
  );
}
