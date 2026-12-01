import { Activity, PanelRight, Settings2, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { ConnectionState, Phase } from '../types';
import { STATE_PRESENTATION } from '../types';
import type { ApiStatus } from '../stores/uiStore';
import { formatIstClock, formatIstDate, formatLatency } from '../utils/format';
import { useClock } from '../hooks/useClock';
import { BrandMark } from './BrandMark';

interface TopBarProps {
  phase: Phase;
  connection: ConnectionState;
  apiStatus: ApiStatus;
  latencyMs: number | null;
  voiceActive: boolean;
  starting: boolean;
  transcriptOpen: boolean;
  onToggleTranscript: () => void;
  onOpenSettings: () => void;
}

function connectionTone(connection: ConnectionState): string {
  if (connection === 'online') return 'ok';
  if (connection === 'connecting' || connection === 'reconnecting') return 'warn';
  if (connection === 'error') return 'error';
  return 'muted';
}

export function TopBar({
  phase,
  connection,
  apiStatus,
  latencyMs,
  voiceActive,
  starting,
  transcriptOpen,
  onToggleTranscript,
  onOpenSettings,
}: TopBarProps) {
  const now = useClock();
  const presentation = STATE_PRESENTATION[phase];
  const tone = connectionTone(connection);

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <BrandMark />
      </div>

      <div className="status-strip" data-tone={tone} aria-live="polite">
        <span className="status-strip__node" />
        <span className="status-strip__label">{presentation.status}</span>
        <span className="status-strip__rule" />
        <span className="status-strip__meta">
          {starting ? 'ALLOCATING CHANNEL' : voiceActive ? `UPLINK ${connection.toUpperCase()}` : 'CHANNEL DORMANT'}
        </span>
      </div>

      <div className="topbar__tools">
        <div className="topbar__telemetry" title="Relay round-trip latency">
          <Activity size={12} strokeWidth={1.6} aria-hidden="true" />
          <span>{formatLatency(latencyMs)}</span>
        </div>

        <div className="topbar__clock" title="Indian Standard Time">
          <span className="topbar__clock-time">{formatIstClock(now)}</span>
          <span className="topbar__clock-meta">IST · {formatIstDate(now)}</span>
        </div>

        <div
          className="topbar__api"
          data-status={apiStatus}
          title={
            apiStatus === 'online'
              ? 'Backend and API configuration reachable'
              : apiStatus === 'checking'
                ? 'Contacting the backend'
                : 'Backend unreachable — voice may be unavailable'
          }
        >
          {apiStatus === 'online' ? (
            <ShieldCheck size={15} strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <ShieldAlert size={15} strokeWidth={1.6} aria-hidden="true" />
          )}
          <span>{apiStatus === 'online' ? 'SECURE' : apiStatus === 'checking' ? 'CHECK' : 'OFFLINE'}</span>
        </div>

        <button
          type="button"
          className={`icon-button ${transcriptOpen ? 'is-active' : ''}`}
          onClick={onToggleTranscript}
          aria-label={transcriptOpen ? 'Hide dialogue log' : 'Show dialogue log'}
          aria-pressed={transcriptOpen}
        >
          <PanelRight size={17} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="icon-button"
          onClick={onOpenSettings}
          aria-label="Open system configuration"
        >
          <Settings2 size={17} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
