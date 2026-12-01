import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { AccessModal } from './components/AccessModal';
import { BootSequence } from './components/BootSequence';
import { CommandDock } from './components/CommandDock';
import { CoreStage } from './components/CoreStage';
import { SettingsDrawer } from './components/SettingsDrawer';
import { StatusReadout } from './components/StatusReadout';
import { TelemetryRail } from './components/TelemetryRail';
import { Toasts } from './components/Toasts';
import { TopBar } from './components/TopBar';
import { TranscriptPanel } from './components/TranscriptPanel';
import { useVoiceSession } from './hooks/useVoiceSession';
import { audioEngine } from './services/audioEngine';
import { useSettingsStore } from './stores/settingsStore';
import { useUiStore } from './stores/uiStore';
import { ACCENTS } from './types';
import { formatLatency } from './utils/format';
import { resolveQuality } from './utils/quality';

export default function App() {
  const [booting, setBooting] = useState(true);
  const session = useVoiceSession();
  const settings = useSettingsStore();
  const updateSettings = useSettingsStore((state) => state.update);
  const ui = useUiStore();

  const accent = ACCENTS[settings.accent];
  const quality = resolveQuality(settings.graphics, settings.reducedMotion);
  const completeBoot = useCallback(() => setBooting(false), []);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', accent.css.primary);
    root.style.setProperty('--accent-2', accent.css.secondary);
    root.style.setProperty('--accent-3', accent.css.tertiary);
    root.style.setProperty('--accent-deep', accent.css.deep);
    root.style.setProperty('--glow', accent.css.glowRgb);
    root.dataset.accent = settings.accent;
    root.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
  }, [accent, settings.accent, settings.reducedMotion]);

  useEffect(() => {
    audioEngine.setVolume(settings.volume);
  }, [settings.volume]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1180px)');
    if (desktop.matches) useUiStore.getState().setTranscriptOpen(true);
  }, []);

  useEffect(() => {
    if (!ui.settingsOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    return () => previous?.focus?.();
  }, [ui.settingsOpen]);

  const liveModel =
    ui.capabilities?.liveModel ?? ui.health?.gemini.liveModel ?? 'GEMINI LIVE';
  const apiOffline = ui.apiStatus === 'offline';
  const geminiMissing = ui.health !== null && !ui.health.gemini.configured;

  return (
    <div
      className="app"
      data-phase={ui.phase}
      data-quality={quality}
      data-reduced-motion={settings.reducedMotion}
    >
      <a className="skip-link" href="#sairo-main">
        Skip to interface
      </a>

      <div className="app__atmosphere" aria-hidden="true">
        <div className="app__aurora app__aurora--one" />
        <div className="app__aurora app__aurora--two" />
        <div className="app__horizon" />
      </div>

      <div className="hud" data-transcript={ui.transcriptOpen ? 'open' : 'closed'}>
        <TopBar
          phase={ui.phase}
          connection={ui.connection}
          apiStatus={ui.apiStatus}
          latencyMs={ui.latencyMs}
          voiceActive={ui.voiceActive}
          starting={ui.starting}
          transcriptOpen={ui.transcriptOpen}
          onToggleTranscript={ui.toggleTranscript}
          onOpenSettings={() => ui.setSettingsOpen(true)}
        />

        <TelemetryRail />

        <main className="stage" id="sairo-main">
          <CoreStage
            phase={booting ? 'boot' : ui.phase}
            accent={accent}
            quality={quality}
            reducedMotion={settings.reducedMotion}
            active={ui.voiceActive}
          />

          <div className="stage__meta stage__meta--left" aria-hidden="true">
            <span>{ui.voiceActive ? 'CHANNEL OPEN' : 'CHANNEL DORMANT'}</span>
            <span>CORE // {quality.toUpperCase()}</span>
          </div>
          <div className="stage__meta stage__meta--right" aria-hidden="true">
            <span>RELAY {formatLatency(ui.latencyMs)}</span>
            <span>{liveModel.toUpperCase()}</span>
          </div>

          <div className="stage__status">
            <StatusReadout
              phase={ui.phase}
              micMuted={ui.micMuted}
              voiceActive={ui.voiceActive}
              stats={ui.stats}
              limits={ui.limits}
            />
          </div>

          <div className="stage__foot" aria-hidden="true">
            <span>16 kHz UPLINK · 24 kHz DOWNLINK · NATIVE AUDIO</span>
            <span className="stage__foot-secure">KEY HELD SERVER-SIDE</span>
          </div>

          {(apiOffline || geminiMissing) && (
            <div className="stage__alert" role="status">
              <span className="stage__alert-dot" />
              {apiOffline
                ? 'RELAY UNREACHABLE · confirm the backend is running and the API base URL is correct.'
                : 'GEMINI KEY NOT CONFIGURED · set the API key on the server and restart.'}
            </div>
          )}
        </main>

        <TranscriptPanel
          open={ui.transcriptOpen}
          onClose={() => ui.setTranscriptOpen(false)}
        />

        <CommandDock
          phase={ui.phase}
          voiceActive={ui.voiceActive}
          starting={ui.starting}
          micMuted={ui.micMuted}
          textBusy={ui.textBusy}
          volume={settings.volume}
          showWaveform={settings.showWaveform}
          onEngage={() => void session.start()}
          onTerminate={session.stop}
          onToggleMute={session.toggleMute}
          onSendText={(text) => void session.sendText(text)}
          onVolume={(volume) => updateSettings({ volume })}
        />
      </div>

      <SettingsDrawer
        open={ui.settingsOpen}
        onClose={() => ui.setSettingsOpen(false)}
        voiceActive={ui.voiceActive}
        starting={ui.starting}
        previewingVoice={ui.previewingVoice}
        onPreviewVoice={(voice) => void session.previewVoice(voice)}
        onRestart={() => {
          ui.setSettingsOpen(false);
          void session.restart();
        }}
        onTerminate={() => {
          ui.setSettingsOpen(false);
          session.stop();
        }}
        onSetInputDevice={(deviceId) => void session.setInputDevice(deviceId)}
        onSetOutputDevice={(deviceId) => void session.setOutputDevice(deviceId)}
      />

      <AccessModal
        open={ui.accessPromptOpen}
        error={ui.accessError}
        pending={ui.accessPending}
        onSubmit={(code) => void session.submitAccessCode(code)}
        onClose={session.cancelAccess}
      />

      <Toasts />

      <AnimatePresence>{booting && <BootSequence onComplete={completeBoot} />}</AnimatePresence>
    </div>
  );
}
