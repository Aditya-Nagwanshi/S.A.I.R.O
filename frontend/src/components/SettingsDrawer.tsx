import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { useMemoryStore } from '../stores/memoryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useUiStore } from '../stores/uiStore';
import {
  ACCENTS,
  FALLBACK_PERSONAS,
  FALLBACK_VOICES,
  GRAPHICS_OPTIONS,
  LANGUAGE_OPTIONS,
  STYLE_OPTIONS,
  type AccentId,
  type GraphicsSetting,
  type SairoSettings,
} from '../types';
import type { LiveLanguage, ResponseStyle } from '../types/protocol';
import { formatCount, formatDuration } from '../utils/format';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  voiceActive: boolean;
  starting: boolean;
  previewingVoice: string | null;
  onPreviewVoice: (voice: string) => void;
  onRestart: () => void;
  onTerminate: () => void;
  onSetInputDevice: (deviceId: string) => void;
  onSetOutputDevice: (deviceId: string) => void;
}

function Section({
  label,
  code,
  children,
}: {
  label: string;
  code: string;
  children: ReactNode;
}) {
  return (
    <section className="settings__section">
      <header className="settings__section-head">
        <h3>{label}</h3>
        <span>{code}</span>
      </header>
      {children}
    </section>
  );
}

function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string; hint?: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="segmented__option"
          data-active={option.value === value}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          title={option.hint}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="toggle-row"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-row__copy">
        <span className="toggle-row__label">{label}</span>
        <span className="toggle-row__hint">{hint}</span>
      </span>
      <span className="toggle" data-on={checked} aria-hidden="true">
        <span className="toggle__knob" />
      </span>
    </button>
  );
}

function deviceLabel(device: MediaDeviceInfo, index: number, kind: string): string {
  return device.label || `${kind} ${index + 1}`;
}

export function SettingsDrawer({
  open,
  onClose,
  voiceActive,
  starting,
  previewingVoice,
  onPreviewVoice,
  onRestart,
  onTerminate,
  onSetInputDevice,
  onSetOutputDevice,
}: SettingsDrawerProps) {
  const settings = useSettingsStore();
  const update = useSettingsStore((state) => state.update);
  const resetSettings = useSettingsStore((state) => state.reset);
  const capabilities = useUiStore((state) => state.capabilities);
  const health = useUiStore((state) => state.health);
  const apiStatus = useUiStore((state) => state.apiStatus);
  const stats = useUiStore((state) => state.stats);
  const limits = useUiStore((state) => state.limits);
  const pushNotice = useUiStore((state) => state.pushNotice);

  const memoryEntries = useMemoryStore((state) => state.entries);
  const addMemory = useMemoryStore((state) => state.add);
  const removeMemory = useMemoryStore((state) => state.remove);
  const clearMemory = useMemoryStore((state) => state.clear);

  const [memoryDraft, setMemoryDraft] = useState('');
  const [memoryStatus, setMemoryStatus] = useState('');
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [deviceNote, setDeviceNote] = useState('');
  const [accessCodeRevision, setAccessCodeRevision] = useState(0);
  // Re-read the tab-held code whenever the drawer opens or the operator clears it.
  const hasAccessCode = useMemo(
    () => api.hasAccessCode(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- these values deliberately invalidate the external sessionStorage read
    [open, accessCodeRevision],
  );
  const drawerRef = useRef<HTMLElement>(null);

  const voices = capabilities?.voices ?? FALLBACK_VOICES;
  const ttsEnabled = capabilities?.ttsEnabled ?? health?.gemini.ttsEnabled ?? false;
  const accessRequired =
    capabilities?.accessCodeRequired ?? health?.accessCodeRequired ?? false;
  const liveModel =
    capabilities?.liveModel ?? health?.gemini.liveModel ?? 'gemini-3.8-live';
  const textModel = capabilities?.textModel ?? health?.gemini.textModel ?? 'gemini-3.8-flash';

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDeviceNote('This browser does not expose audio device selection.');
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const nextInputs = devices.filter((device) => device.kind === 'audioinput');
      const nextOutputs = devices.filter((device) => device.kind === 'audiooutput');
      setInputs(nextInputs);
      setOutputs(nextOutputs);
      const unlabelled = nextInputs.some((device) => !device.label);
      setDeviceNote(
        unlabelled
          ? 'Device names unlock after microphone permission is granted.'
          : nextOutputs.length === 0
            ? 'Output routing is not exposed by this browser; system default is used.'
            : '',
      );
    } catch {
      setDeviceNote('Audio devices could not be enumerated.');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      void refreshDevices();
      drawerRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, refreshDevices]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !navigator.mediaDevices?.addEventListener) return;
    const handler = () => void refreshDevices();
    navigator.mediaDevices.addEventListener('devicechange', handler);
    return () => navigator.mediaDevices.removeEventListener('devicechange', handler);
  }, [open, refreshDevices]);

  const addMemoryEntry = (event: FormEvent) => {
    event.preventDefault();
    const result = addMemory(memoryDraft);
    setMemoryStatus(result.message);
    if (result.ok) {
      setMemoryDraft('');
      pushNotice({
        tone: 'success',
        title: 'Memory indexed',
        message: 'This line will be offered to S.A.I.R.O. at the start of your next session.',
        ttlMs: 4200,
      });
    }
  };

  const clearMemoryEntries = () => {
    if (memoryEntries.length === 0) return;
    if (window.confirm('Delete every saved memory entry? This cannot be undone.')) {
      clearMemory();
      setMemoryStatus('Saved memory cleared.');
    }
  };

  const resetPreferences = () => {
    if (window.confirm('Restore all interface, voice and audio settings to their defaults?')) {
      resetSettings();
      setMemoryStatus('');
    }
  };

  const updateSetting = <K extends keyof SairoSettings>(key: K, value: SairoSettings[K]) => {
    update({ [key]: value } as Pick<SairoSettings, K>);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="settings-layer"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
        >
          <button
            type="button"
            className="settings-layer__scrim"
            aria-label="Close system configuration"
            onClick={onClose}
          />
          <motion.aside
            ref={drawerRef}
            className="settings"
            role="dialog"
            aria-modal="true"
            aria-label="System configuration"
            tabIndex={-1}
            initial={{ x: 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 60, opacity: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            <header className="settings__head">
              <div>
                <div className="settings__title">SYSTEM CONFIGURATION</div>
                <div className="settings__sub">PERSONALITY · AUDIO · INTERFACE · MEMORY</div>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={onClose}
                aria-label="Close system configuration"
              >
                <X size={17} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </header>

            <div className="settings__scroll">
              {voiceActive && (
                <div className="settings__banner">
                  <div className="settings__banner-copy">
                    <strong>LIVE SESSION ACTIVE</strong>
                    <p>
                      Voice, personality, language, memory and style are applied when a session opens.
                      Restart to apply changes. The transcript remains.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={onRestart}
                    disabled={starting}
                  >
                    {starting ? 'REINITIALISING…' : 'RESTART LINK'}
                  </button>
                </div>
              )}

              <Section label="Voice channel" code="V-01">
                <div className="voice-list">
                  {voices.map((voice) => {
                    const selected = settings.voice === voice.id;
                    const previewing = previewingVoice === voice.id;
                    return (
                      <div
                        key={voice.id}
                        className="voice-row"
                        data-selected={selected}
                      >
                        <button
                          type="button"
                          className="voice-row__select"
                          onClick={() => updateSetting('voice', voice.id)}
                          aria-pressed={selected}
                        >
                          <span className="voice-row__radio" aria-hidden="true" />
                          <span className="voice-row__copy">
                            <span className="voice-row__name">
                              {voice.label}
                              {voice.recommended && <em>SIGNATURE</em>}
                            </span>
                            <span className="voice-row__tone">{voice.tone}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="voice-row__audition"
                          onClick={() => onPreviewVoice(voice.id)}
                          disabled={previewingVoice !== null || starting}
                          aria-label={`Audition ${voice.label}`}
                          title="Audition this voice"
                        >
                          {previewing ? (
                            <LoaderCircle size={14} className="spin" aria-hidden="true" />
                          ) : (
                            <Play size={13} strokeWidth={1.8} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <p className="settings__note">
                  Voices are native Gemini Live audio voices. Auditions use server-side TTS and never
                  expose the API key.
                </p>
              </Section>

              <Section label="Personality protocol" code="P-02">
                <div className="persona-list">
                  {FALLBACK_PERSONAS.map((persona) => (
                    <button
                      key={persona.id}
                      type="button"
                      className="persona"
                      data-active={settings.persona === persona.id}
                      onClick={() => updateSetting('persona', persona.id)}
                      aria-pressed={settings.persona === persona.id}
                    >
                      <span className="persona__marker" aria-hidden="true" />
                      <span className="persona__copy">
                        <span className="persona__label">{persona.label}</span>
                        <span className="persona__description">{persona.description}</span>
                      </span>
                    </button>
                  ))}
                </div>
                {settings.persona === 'custom' && (
                  <div className="field">
                    <label htmlFor="sairo-custom-persona">CUSTOM DIRECTIVES</label>
                    <textarea
                      id="sairo-custom-persona"
                      value={settings.customPersona}
                      onChange={(event) => updateSetting('customPersona', event.target.value)}
                      maxLength={1200}
                      rows={5}
                      placeholder="Describe the delivery, attitude and boundaries you want layered over S.A.I.R.O.'s core identity."
                    />
                    <span className="field__count">{settings.customPersona.length} / 1200</span>
                  </div>
                )}
              </Section>

              <Section label="Language & cadence" code="L-03">
                <div className="field">
                  <label>SPOKEN LANGUAGE</label>
                  <Segmented
                    label="Spoken language"
                    value={settings.language}
                    options={LANGUAGE_OPTIONS.map((option) => ({
                      value: option.value,
                      label: option.label,
                      hint: option.hint,
                    }))}
                    onChange={(value) => updateSetting('language', value as LiveLanguage)}
                  />
                  <span className="field__hint">
                    {LANGUAGE_OPTIONS.find((option) => option.value === settings.language)?.hint}
                  </span>
                </div>
                <div className="field">
                  <label>RESPONSE LENGTH</label>
                  <Segmented
                    label="Response length"
                    value={settings.responseStyle}
                    options={STYLE_OPTIONS}
                    onChange={(value) => updateSetting('responseStyle', value as ResponseStyle)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="sairo-username">OPERATOR DESIGNATION</label>
                  <input
                    id="sairo-username"
                    type="text"
                    value={settings.userName}
                    onChange={(event) => updateSetting('userName', event.target.value)}
                    maxLength={40}
                    placeholder="Optional name S.A.I.R.O. may use"
                  />
                </div>
              </Section>

              <Section label="Audio routing" code="A-04">
                <div className="field field--row">
                  <label htmlFor="sairo-volume-setting">OUTPUT LEVEL</label>
                  <div className="inline-range">
                    <input
                      id="sairo-volume-setting"
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={settings.volume}
                      onChange={(event) => updateSetting('volume', Number(event.target.value))}
                    />
                    <span>{Math.round(settings.volume * 100)}%</span>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="sairo-mic-device">MICROPHONE INPUT</label>
                  <div className="device-row">
                    <select
                      id="sairo-mic-device"
                      value={settings.micDeviceId}
                      onChange={(event) => void onSetInputDevice(event.target.value)}
                    >
                      <option value="">System default</option>
                      {inputs.map((device, index) => (
                        <option key={device.deviceId || `input-${index}`} value={device.deviceId}>
                          {deviceLabel(device, index, 'Microphone')}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="icon-button icon-button--sm"
                      onClick={() => void refreshDevices()}
                      aria-label="Refresh audio devices"
                      title="Refresh audio devices"
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="sairo-output-device">OUTPUT DEVICE</label>
                  <select
                    id="sairo-output-device"
                    value={settings.outputDeviceId}
                    onChange={(event) => void onSetOutputDevice(event.target.value)}
                  >
                    <option value="">System default</option>
                    {outputs.map((device, index) => (
                      <option key={device.deviceId || `output-${index}`} value={device.deviceId}>
                        {deviceLabel(device, index, 'Output')}
                      </option>
                    ))}
                  </select>
                </div>
                {deviceNote && <p className="settings__note">{deviceNote}</p>}
              </Section>

              <Section label="Holographic substrate" code="H-05">
                <div className="field">
                  <label>RENDER QUALITY</label>
                  <Segmented
                    label="Render quality"
                    value={settings.graphics}
                    options={GRAPHICS_OPTIONS}
                    onChange={(value) => updateSetting('graphics', value as GraphicsSetting)}
                  />
                  <span className="field__hint">
                    {GRAPHICS_OPTIONS.find((option) => option.value === settings.graphics)?.hint}
                  </span>
                </div>
                <div className="field">
                  <label>SPECTRUM</label>
                  <div className="swatches" role="group" aria-label="Interface accent">
                    {Object.values(ACCENTS).map((accent) => (
                      <button
                        key={accent.id}
                        type="button"
                        className="swatch"
                        data-active={settings.accent === accent.id}
                        onClick={() => updateSetting('accent', accent.id as AccentId)}
                        aria-pressed={settings.accent === accent.id}
                        aria-label={accent.label}
                        style={{ '--swatch': accent.css.primary } as CSSProperties}
                      >
                        <span />
                        {accent.label}
                      </button>
                    ))}
                  </div>
                </div>
                <Toggle
                  label="Reduced motion"
                  hint="Calms orbital motion and clamps rendering to the low-power profile."
                  checked={settings.reducedMotion}
                  onChange={(checked) => updateSetting('reducedMotion', checked)}
                />
                <Toggle
                  label="Live waveform"
                  hint="Show the real input/output oscilloscope in the command dock."
                  checked={settings.showWaveform}
                  onChange={(checked) => updateSetting('showWaveform', checked)}
                />
                <Toggle
                  label="Narrate typed replies"
                  hint={
                    ttsEnabled
                      ? 'Synthesise typed answers with the selected Gemini voice.'
                      : 'Server-side TTS is disabled. Enable ENABLE_TTS on the backend to use this.'
                  }
                  checked={settings.speakTypedReplies}
                  disabled={!ttsEnabled}
                  onChange={(checked) => updateSetting('speakTypedReplies', checked)}
                />
              </Section>

              <Section label="Persistent memory" code="M-06">
                <p className="settings__note settings__note--tight">
                  Only lines you add here are sent, as reference data, when a new session opens. Entries
                  live in this browser and can be deleted at any time.
                </p>
                <form className="memory-form" onSubmit={addMemoryEntry}>
                  <label className="sr-only" htmlFor="sairo-memory-input">
                    New memory entry
                  </label>
                  <input
                    id="sairo-memory-input"
                    type="text"
                    value={memoryDraft}
                    onChange={(event) => {
                      setMemoryDraft(event.target.value);
                      setMemoryStatus('');
                    }}
                    maxLength={280}
                    placeholder="e.g. Prefers concise strategic briefings."
                  />
                  <button type="submit" className="text-button" disabled={!memoryDraft.trim()}>
                    <Plus size={13} aria-hidden="true" />
                    INDEX
                  </button>
                </form>
                {memoryStatus && <p className="settings__status">{memoryStatus}</p>}
                {memoryEntries.length > 0 ? (
                  <ul className="memory-list">
                    {memoryEntries.map((entry) => (
                      <li key={entry.id}>
                        <span>{entry.text}</span>
                        <button
                          type="button"
                          className="icon-button icon-button--sm"
                          onClick={() => removeMemory(entry.id)}
                          aria-label={`Delete memory: ${entry.text}`}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="settings__empty">No persistent memory entries.</p>
                )}
                <div className="settings__inline-actions">
                  <span>{memoryEntries.length} / 12 SLOTS</span>
                  <button
                    type="button"
                    className="text-button text-button--danger"
                    onClick={clearMemoryEntries}
                    disabled={memoryEntries.length === 0}
                  >
                    CLEAR ALL
                  </button>
                </div>
              </Section>

              <Section label="API & session" code="S-07">
                <dl className="status-list">
                  <div>
                    <dt>BACKEND</dt>
                    <dd data-state={apiStatus}>{apiStatus.toUpperCase()}</dd>
                  </div>
                  <div>
                    <dt>GEMINI</dt>
                    <dd data-state={health?.gemini.configured ? 'online' : 'offline'}>
                      {health?.gemini.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}
                    </dd>
                  </div>
                  <div>
                    <dt>LIVE MODEL</dt>
                    <dd>{liveModel}</dd>
                  </div>
                  <div>
                    <dt>TEXT MODEL</dt>
                    <dd>{textModel}</dd>
                  </div>
                  <div>
                    <dt>SPEECH SYNTHESIS</dt>
                    <dd data-state={ttsEnabled ? 'online' : 'offline'}>
                      {ttsEnabled ? 'AVAILABLE' : 'DISABLED'}
                    </dd>
                  </div>
                  <div>
                    <dt>ACCESS GATE</dt>
                    <dd data-state={accessRequired ? 'warn' : 'online'}>
                      {accessRequired ? 'REQUIRED' : 'OPEN'}
                    </dd>
                  </div>
                  <div>
                    <dt>SESSION USAGE</dt>
                    <dd>
                      {formatDuration(stats.secondsUsed, true)}
                      {limits ? ` / ${formatDuration(limits.maxSeconds, true)}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt>TOKENS OBSERVED</dt>
                    <dd>{stats.tokens === null ? '--' : formatCount(stats.tokens)}</dd>
                  </div>
                </dl>
                <div className="settings__inline-actions">
                  <span className="settings__secure">
                    <ShieldCheck size={13} aria-hidden="true" />
                    API key is held server-side and never reaches this browser.
                  </span>
                  {hasAccessCode && (
                    <button
                      type="button"
                      className="text-button text-button--danger"
                      onClick={() => {
                        api.clearAccessCode();
                        setAccessCodeRevision((revision) => revision + 1);
                        pushNotice({
                          tone: 'info',
                          title: 'Access code cleared',
                          message: 'The stored code for this tab has been removed.',
                        });
                      }}
                    >
                      CLEAR CODE
                    </button>
                  )}
                </div>
              </Section>
            </div>

            <footer className="settings__foot">
              <button
                type="button"
                className="text-button text-button--danger"
                onClick={resetPreferences}
              >
                RESTORE DEFAULTS
              </button>
              <div className="settings__foot-actions">
                {voiceActive && (
                  <button type="button" className="text-button" onClick={onTerminate}>
                    TERMINATE SESSION
                  </button>
                )}
                <button type="button" className="text-button text-button--primary" onClick={onClose}>
                  CLOSE PANEL
                </button>
              </div>
            </footer>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
