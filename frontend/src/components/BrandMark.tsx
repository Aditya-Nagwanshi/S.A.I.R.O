import { motion } from 'framer-motion';

interface BrandMarkProps {
  compact?: boolean;
}

export function BrandMark({ compact = false }: BrandMarkProps) {
  return (
    <div className={`brand ${compact ? 'brand--compact' : ''}`}>
      <svg
        className="brand__mark"
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="sairo-brand-gradient" x1="10" y1="8" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--accent-3)" />
            <stop offset="0.55" stopColor="var(--accent)" />
            <stop offset="1" stopColor="var(--accent-2)" />
          </linearGradient>
        </defs>
        <motion.path
          d="M32 3 57 17.5v29L32 61 7 46.5v-29L32 3Z"
          stroke="url(#sairo-brand-gradient)"
          strokeWidth="1.4"
          opacity="0.9"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 0.9 }}
          transition={{ duration: 1.4, ease: 'easeInOut' }}
        />
        <circle cx="32" cy="32" r="12.5" stroke="url(#sairo-brand-gradient)" strokeWidth="1.1" opacity="0.55" />
        <circle cx="32" cy="32" r="4.1" fill="url(#sairo-brand-gradient)" />
        <path d="M32 12v8M32 44v8M12 32h8M44 32h8" stroke="var(--accent-3)" strokeWidth="1.1" opacity="0.65" />
        <motion.circle
          cx="32"
          cy="32"
          r="20"
          stroke="var(--accent)"
          strokeWidth="0.8"
          strokeDasharray="3 9"
          opacity="0.5"
          animate={{ rotate: 360 }}
          transition={{ duration: 40, repeat: Infinity, ease: 'linear' }}
          style={{ transformOrigin: '32px 32px' }}
        />
      </svg>
      <div className="brand__text">
        <div className="brand__wordmark">
          S<span>.</span>A<span>.</span>I<span>.</span>R<span>.</span>O<span>.</span>
        </div>
        {!compact && (
          <div className="brand__subline">SENTIENT INTELLIGENCE · GEMINI LIVE</div>
        )}
      </div>
    </div>
  );
}
