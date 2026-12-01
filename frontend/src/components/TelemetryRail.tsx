import { LockKeyhole } from 'lucide-react';
import type { Phase } from '../types';
import {
  FALLBACK_PERSONAS,
  LANGUAGE_OPTIONS,
} from '../types';
import { useMemoryStore } from '../stores/memoryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useUiStore } from '../stores/uiStore';
import { resolveQuality } from '../utils/quality';
import {
  formatCount,
  formatDuration,
  formatLatency,
} from '../utils/format';

const PHASE_STEPS: Array<{ key: string; label: string; phases: Phase[] }> = [
  { key: 'standby', label: 'STANDBY', phases: ['boot', 'idle', 'connecting'] },
  { key: 'listen', label: 'LISTEN', phases: ['listening'] },
  { key: 'reason', label: 'REASON', phases: ['thinking'] },
  { key: 'speak', label: 'SPEAK', phases: ['speaking'] },
  { key: 'recover', label: 'RECOVER', phases: ['reconnecting', 'error'] },
];

function connectionLabel(connection: string): string {
  switch (connection) {
    case 'online':
      return 'LOCKED';
    case 'connecting':
      return 'SYNCING';
    case 'reconnecting':
      return 'REACQUIRE';
    case 'error':
      return 'FAULT';
    default:
      return 'DORMANT';
  }
}

function signalBars(latency: number | null): number {
  if (latency === null || !Number.isFinite(latency)) return 0;
  if (latency < 90) return 5;
  if (latency < 160) return 4;
  if (latency < 260) return 3;
  if (latency < 420) return 2;
  return 1;
}

function Metric({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'ok' | 'warn' | 'error' | 'muted';
}) {
  return (
    <div className="metric" data-tone={tone}>
      <span className="metric__label">{label}</span>
      <span className="metric__value">{value}</span>
      {hint && <span className="metric__hint">{hint}</span>}
    </div>
  );
}

export function TelemetryRail() {
  const phase = useUiStore((state) => state.phase);
  const connection = useUiStore((state) => state.connection);
  const stats = useUiStore((state) => state.stats);
  const limits = useUiStore((state) => state.limits);
  const capabilities = useUiStore((state) => state.capabilities);
  const health = useUiStore((state) => state.health);
  const settings = useSettingsStore();
  const memoryCount = useMemoryStore((state) => state.entries.length);

  const quality = resolveQuality(settings.graphics, settings.reducedMotion);
  const language = LANGUAGE_OPTIONS.find((option) => option.value === settings.language);
  const persona = FALLBACK_PERSONAS.find((option) => option.id === settings.persona);
  const bars = signalBars(stats.latencyMs);
  const tone =
    connection === 'online'
      ? 'ok'
      : connection === 'error'
        ? 'error'
        : connection === 'connecting' || connection === 'reconnecting'
          ? 'warn'
          : 'muted';

  return (
    <aside className="rail rail--left" aria-label="System telemetry">
      <div className="rail__heading">
        <span>SYSTEM VITALS</span>
        <span className="rail__code">S-01</span>
      </div>

      <div className="phase-ladder" role="list" aria-label="Conversation pipeline">
        {PHASE_STEPS.map((step, index) => {
          const active = step.phases.includes(phase);
          const passed =
            !active &&
            PHASE_STEPS.findIndex((candidate) => candidate.phases.includes(phase)) > index;
          return (
            <div
              className="phase-ladder__row"
              data-active={active}
              data-passed={passed}
              key={step.key}
              role="listitem"
            >
              <span className="phase-ladder__index">{String(index + 1).padStart(2, '0')}</span>
              <span className="phase-ladder__track">
                <span className="phase-ladder__node" />
              </span>
              <span className="phase-ladder__label">{step.label}</span>
              <span className="phase-ladder__state">{active ? 'ACTIVE' : passed ? 'PASS' : 'IDLE'}</span>
            </div>
          );
        })}
      </div>

      <div className="rail__rule" />

      <div className="metrics">
        <Metric
          label="UPLINK"
          value={connectionLabel(connection)}
          hint={`${capabilities?.liveModel ?? health?.gemini.liveModel ?? 'GEMINI LIVE'}`}
          tone={tone}
        />
        <div className="signal" aria-label={`Connection quality ${bars} of 5`}>
          <span className="signal__label">SIGNAL</span>
          <span className="signal__bars" data-bars={bars}>
            {[1, 2, 3, 4, 5].map((bar) => (
              <i key={bar} data-on={bar <= bars} />
            ))}
          </span>
          <span className="signal__value">{formatLatency(stats.latencyMs)}</span>
        </div>
        <Metric
          label="SESSION"
          value={formatDuration(stats.secondsUsed, true)}
          hint={limits ? `CAP ${formatDuration(limits.maxSeconds, true)}` : 'AWAITING LINK'}
        />
        <Metric
          label="TURNS"
          value={`${String(stats.turns).padStart(2, '0')}${limits ? ` / ${limits.maxTurns}` : ''}`}
          hint="EXCHANGES RECORDED"
        />
        <Metric
          label="TOKENS"
          value={stats.tokens === null ? '--' : formatCount(stats.tokens)}
          hint="LIVE CONTEXT WINDOW"
        />
        <Metric
          label="RENDER"
          value={quality.toUpperCase()}
          hint="ADAPTIVE SUBSTRATE"
        />
      </div>

      <div className="rail__rule" />

      <div className="rail__heading rail__heading--sub">
        <span>CHANNEL</span>
        <span className="rail__code">C-04</span>
      </div>

      <dl className="channel-list">
        <div>
          <dt>VOICE</dt>
          <dd>{settings.voice.toUpperCase()}</dd>
        </div>
        <div>
          <dt>LANGUAGE</dt>
          <dd>{language?.label ?? 'AUTO'}</dd>
        </div>
        <div>
          <dt>PROTOCOL</dt>
          <dd>{persona?.label ?? 'CINEMATIC STRATEGIST'}</dd>
        </div>
        <div>
          <dt>MEMORY</dt>
          <dd>{memoryCount === 0 ? 'NONE SAVED' : `${memoryCount} SAVED`}</dd>
        </div>
      </dl>

      <div className="rail__footer">
        <LockKeyhole size={12} strokeWidth={1.6} aria-hidden="true" />
        <span>GEMINI KEY: SERVER-SIDE ONLY</span>
      </div>
    </aside>
  );
}
