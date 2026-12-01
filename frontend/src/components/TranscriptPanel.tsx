import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Trash2, X } from 'lucide-react';
import { useConversationStore } from '../stores/conversationStore';
import { formatTimestamp } from '../utils/format';

interface TranscriptPanelProps {
  open: boolean;
  onClose: () => void;
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function TranscriptPanel({ open, onClose }: TranscriptPanelProps) {
  const messages = useConversationStore((state) => state.messages);
  const clear = useConversationStore((state) => state.clear);
  const exportLog = useConversationStore((state) => state.export);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const last = messages[messages.length - 1];

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, messages.length, last?.text]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copyLog = async () => {
    const ok = await writeClipboard(exportLog());
    if (ok) setCopied(true);
  };

  const downloadLog = () => {
    const blob = new Blob([exportLog()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sairo-dialogue-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const clearLog = () => {
    if (messages.length === 0) return;
    if (window.confirm('Clear the dialogue log for this tab? Saved memory is not affected.')) {
      clear();
    }
  };

  return (
    <aside className="transcript" data-open={open} aria-label="Dialogue log">
      <header className="transcript__head">
        <div>
          <div className="transcript__title">
            DIALOGUE LOG
            <span className="transcript__count">{String(messages.length).padStart(2, '0')}</span>
          </div>
          <div className="transcript__sub">TRANSCRIPTION · THIS TAB ONLY</div>
        </div>
        <div className="transcript__actions">
          <button
            type="button"
            className="icon-button icon-button--sm"
            onClick={copyLog}
            disabled={messages.length === 0}
            aria-label="Copy dialogue log"
            title="Copy dialogue log"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-button icon-button--sm"
            onClick={downloadLog}
            disabled={messages.length === 0}
            aria-label="Download dialogue log"
            title="Download dialogue log"
          >
            <Download size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button icon-button--sm"
            onClick={clearLog}
            disabled={messages.length === 0}
            aria-label="Clear dialogue log"
            title="Clear dialogue log"
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button icon-button--sm transcript__close"
            onClick={onClose}
            aria-label="Close dialogue log"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="transcript__body" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="transcript__empty">
            <span className="transcript__empty-mark">∅</span>
            <p>No dialogue logged.</p>
            <p className="transcript__empty-hint">
              Engage the uplink and speak, or transmit a typed directive. Both channels are transcribed
              here.
            </p>
          </div>
        ) : (
          <ol className="transcript__list">
            {messages.map((message) => {
              if (message.role === 'system') {
                return (
                  <li
                    key={message.id}
                    className="transcript__system"
                    data-error={message.error}
                  >
                    <span>SYSTEM</span>
                    <p>{message.text}</p>
                  </li>
                );
              }
              const isUser = message.role === 'user';
              return (
                <li
                  key={message.id}
                  className="transcript__entry"
                  data-role={isUser ? 'user' : 'model'}
                  data-error={message.error}
                >
                  <div className="transcript__entry-head">
                    <span className="transcript__speaker">{isUser ? 'OPERATOR' : 'S.A.I.R.O.'}</span>
                    <span className="transcript__time">{formatTimestamp(message.timestamp)}</span>
                  </div>
                  <p className="transcript__text">
                    {message.text || (message.streaming ? '' : '—')}
                    {message.streaming && <span className="transcript__cursor" aria-hidden="true" />}
                  </p>
                  {message.error && <span className="transcript__error">TRANSMISSION INCOMPLETE</span>}
                </li>
              );
            })}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      <footer className="transcript__foot">
        <span className="transcript__pulse" />
        Stored in this tab only · not recorded server-side
      </footer>
    </aside>
  );
}
