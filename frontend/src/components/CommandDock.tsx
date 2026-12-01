import { useState, type FormEvent } from 'react';
import {
  LoaderCircle,
  Mic,
  MicOff,
  Power,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import type { Phase } from '../types';
import { Waveform } from './Waveform';

interface CommandDockProps {
  phase: Phase;
  voiceActive: boolean;
  starting: boolean;
  micMuted: boolean;
  textBusy: boolean;
  volume: number;
  showWaveform: boolean;
  onEngage: () => void;
  onTerminate: () => void;
  onToggleMute: () => void;
  onSendText: (text: string) => void;
  onVolume: (volume: number) => void;
}

export function CommandDock({
  phase,
  voiceActive,
  starting,
  micMuted,
  textBusy,
  volume,
  showWaveform,
  onEngage,
  onTerminate,
  onToggleMute,
  onSendText,
  onVolume,
}: CommandDockProps) {
  const [draft, setDraft] = useState('');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || textBusy) return;
    onSendText(text);
    setDraft('');
  };

  const engageLabel = starting
    ? 'ESTABLISHING'
    : voiceActive
      ? 'TERMINATE SESSION'
      : 'ENGAGE UPLINK';

  return (
    <footer className="dock" data-live={voiceActive}>
      {showWaveform && (
        <div className="dock__wave">
          <span className="dock__wave-label">AUDIO SIGNAL</span>
          <Waveform active={voiceActive} />
          <span className="dock__wave-meta" data-phase={phase}>
            {voiceActive ? (micMuted ? 'INPUT MUTED' : 'BIDIRECTIONAL') : 'STANDBY'}
          </span>
        </div>
      )}

      <div className="dock__controls">
        <button
          type="button"
          className="engage"
          data-live={voiceActive}
          onClick={voiceActive ? onTerminate : onEngage}
          disabled={starting}
          aria-busy={starting}
        >
          <span className="engage__icon">
            {starting ? (
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
            ) : voiceActive ? (
              <Square size={14} strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <Power size={16} strokeWidth={1.8} aria-hidden="true" />
            )}
          </span>
          <span className="engage__text">{engageLabel}</span>
          <span className="engage__corner engage__corner--a" aria-hidden="true" />
          <span className="engage__corner engage__corner--b" aria-hidden="true" />
        </button>

        <button
          type="button"
          className="dock__mic"
          data-muted={micMuted}
          onClick={onToggleMute}
          disabled={!voiceActive}
          aria-pressed={micMuted}
          aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
          title={voiceActive ? (micMuted ? 'Unmute microphone' : 'Mute microphone') : 'Engage the uplink to enable the microphone'}
        >
          {micMuted ? (
            <MicOff size={17} strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <Mic size={17} strokeWidth={1.6} aria-hidden="true" />
          )}
          <span>{micMuted ? 'MUTED' : 'MIC'}</span>
        </button>

        <form className="composer" onSubmit={submit}>
          <label className="sr-only" htmlFor="sairo-directive">
            Type a directive for S.A.I.R.O.
          </label>
          <input
            id="sairo-directive"
            className="composer__input"
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Transmit a directive…"
            maxLength={2000}
            autoComplete="off"
            spellCheck={false}
          />
          <span className="composer__hint">ENTER TO TRANSMIT · VOICE BARGE-IN ENABLED</span>
          <button
            type="submit"
            className="composer__send"
            disabled={!draft.trim() || textBusy}
            aria-label="Transmit directive"
          >
            {textBusy ? (
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
            ) : (
              <Send size={15} strokeWidth={1.8} aria-hidden="true" />
            )}
          </button>
        </form>

        <div className="volume">
          <Volume2 size={15} strokeWidth={1.6} aria-hidden="true" />
          <label className="sr-only" htmlFor="sairo-volume">
            Output volume
          </label>
          <input
            id="sairo-volume"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(event) => onVolume(Number(event.target.value))}
          />
          <span className="volume__value">{Math.round(volume * 100)}</span>
        </div>
      </div>
    </footer>
  );
}
