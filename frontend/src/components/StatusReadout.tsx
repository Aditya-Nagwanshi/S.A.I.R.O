import { AnimatePresence, motion } from 'framer-motion';
import type { Phase, VoiceStats } from '../types';
import { STATE_PRESENTATION } from '../types';
import type { SessionLimits } from '../stores/uiStore';
import { formatDuration, ordinal } from '../utils/format';

interface StatusReadoutProps {
  phase: Phase;
  micMuted: boolean;
  voiceActive: boolean;
  stats: VoiceStats;
  limits: SessionLimits | null;
}

export function StatusReadout({
  phase,
  micMuted,
  voiceActive,
  stats,
  limits,
}: StatusReadoutProps) {
  const presentation = STATE_PRESENTATION[phase];
  const warning = Boolean(presentation.warning);
  const subline = micMuted && voiceActive
    ? 'Input channel muted. Unmute to resume speaking.'
    : presentation.subline;

  return (
    <section className="status-readout" data-warning={warning} aria-live="polite">
      <div className="status-readout__eyebrow">
        <span className="status-readout__tick" />
        {presentation.eyebrow}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.h1
          key={phase}
          className="status-readout__headline"
          initial={{ opacity: 0, y: 12, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
        >
          {presentation.headline}
        </motion.h1>
      </AnimatePresence>

      <p className="status-readout__subline">{subline}</p>

      <div className="status-readout__meta">
        <span>
          TURN {String(Math.min(stats.turns + 1, limits?.maxTurns ?? 999)).padStart(2, '0')}
          <em> / {limits ? limits.maxTurns : '--'}</em>
        </span>
        <span className="status-readout__divider" aria-hidden="true" />
        <span>{formatDuration(stats.secondsUsed, true)}</span>
        <span className="status-readout__divider" aria-hidden="true" />
        <span>{ordinal(Math.max(1, stats.turns + 1))} EXCHANGE</span>
      </div>
    </section>
  );
}
