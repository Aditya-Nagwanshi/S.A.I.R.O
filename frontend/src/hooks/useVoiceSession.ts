import { useCallback, useEffect, useRef } from 'react';
import { ApiError, api } from '../services/api';
import {
  AudioEngineError,
  MicrophoneError,
  audioEngine,
} from '../services/audioEngine';
import { LiveClient } from '../services/liveClient';
import { useConversationStore } from '../stores/conversationStore';
import { useMemoryStore } from '../stores/memoryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useUiStore } from '../stores/uiStore';
import type { TranscriptMessage } from '../types';
import type {
  LiveServerEvent,
  SessionBootstrap,
  SessionSettings,
} from '../types/protocol';

const BOOTSTRAP_REFRESH_WINDOW_MS = 90_000;

function isAccessError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 401 &&
    (error.code === 'ACCESS_CODE_REQUIRED' || error.code === 'UNAUTHORIZED')
  );
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof MicrophoneError || error instanceof AudioEngineError) {
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return 'An unexpected fault occurred.';
}

function snapshotSettings(): SessionSettings {
  const settings = useSettingsStore.getState();
  return {
    voice: settings.voice,
    persona: settings.persona,
    customPersona:
      settings.persona === 'custom' && settings.customPersona.trim()
        ? settings.customPersona.trim()
        : undefined,
    language: settings.language,
    responseStyle: settings.responseStyle,
    memory: useMemoryStore.getState().texts(),
    userName: settings.userName.trim() || undefined,
  };
}

function buildChatHistory(messages: TranscriptMessage[]): Array<{
  role: 'user' | 'assistant';
  content: string;
}> {
  return messages
    .filter(
      (message) =>
        message.role !== 'system' &&
        !message.error &&
        message.text.trim().length > 0,
    )
    .slice(-20)
    .map((message) => ({
      role: message.role === 'model' ? ('assistant' as const) : ('user' as const),
      content: message.text.trim().slice(0, 4000),
    }));
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * Single owner of the voice lifecycle: token bootstrap, microphone capture,
 * Live WebSocket relay, typed-chat fallback, TTS and recovery.
 *
 * The Gemini API key never enters this process. The browser only ever holds a
 * short-lived, HMAC-signed session token.
 */
export function useVoiceSession() {
  const liveRef = useRef<LiveClient | null>(null);
  const bootstrapRef = useRef<SessionBootstrap | null>(null);
  const textTokenRef = useRef<SessionBootstrap | null>(null);
  const startLockRef = useRef(false);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const voiceActiveRef = useRef(false);
  const turnCompleteRef = useRef(false);
  const drainTimerRef = useRef<number | null>(null);
  const playbackEndTimerRef = useRef<number | null>(null);
  const thinkingTimerRef = useRef<number | null>(null);
  const textAbortRef = useRef<AbortController | null>(null);
  const textBusyRef = useRef(false);
  const pendingActionRef = useRef<(() => Promise<void>) | null>(null);
  const retryRef = useRef<() => void>(() => undefined);
  // Stable indirection for retry-after-access flows; assigned by effects below
  // so no callback references itself before it is declared.
  const startRef = useRef<() => Promise<boolean>>(async () => false);
  const sendTextRef = useRef<(text: string) => Promise<void>>(async () => undefined);
  const previewVoiceRef = useRef<(voice: string) => Promise<void>>(async () => undefined);

  const clearDrain = useCallback(() => {
    if (drainTimerRef.current !== null) {
      window.clearInterval(drainTimerRef.current);
      drainTimerRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    clearDrain();
    if (playbackEndTimerRef.current !== null) {
      window.clearTimeout(playbackEndTimerRef.current);
      playbackEndTimerRef.current = null;
    }
    if (thinkingTimerRef.current !== null) {
      window.clearTimeout(thinkingTimerRef.current);
      thinkingTimerRef.current = null;
    }
  }, [clearDrain]);

  const finishTurn = useCallback(() => {
    turnCompleteRef.current = false;
    const state = useUiStore.getState();
    if (!state.voiceActive) return;
    if (state.phase === 'speaking' || state.phase === 'thinking') {
      state.setPhase('listening');
    }
  }, []);

  const waitForPlayback = useCallback(
    (onDone: () => void) => {
      clearDrain();
      let elapsed = 0;
      drainTimerRef.current = window.setInterval(() => {
        elapsed += 120;
        if (!audioEngine.isPlaying() || elapsed >= 12_000) {
          clearDrain();
          onDone();
        }
      }, 120);
    },
    [clearDrain],
  );

  const requestAccess = useCallback(
    (action: (() => Promise<void>) | null, error = '') => {
      pendingActionRef.current = action;
      useUiStore.getState().openAccessPrompt(error);
    },
    [],
  );

  const stop = useCallback(() => {
    generationRef.current += 1;
    clearTimers();
    turnCompleteRef.current = false;
    textAbortRef.current?.abort();
    textAbortRef.current = null;
    textBusyRef.current = false;

    const client = liveRef.current;
    liveRef.current = null;
    if (client) {
      client.close();
    } else if (bootstrapRef.current) {
      void api.revokeSession(bootstrapRef.current.token);
    }
    bootstrapRef.current = null;
    const textToken = textTokenRef.current;
    textTokenRef.current = null;
    if (textToken) void api.revokeSession(textToken.token);

    audioEngine.flushPlayback();
    audioEngine.stopCapture();
    voiceActiveRef.current = false;

    const state = useUiStore.getState();
    state.setVoiceActive(false);
    state.setStarting(false);
    state.setTextBusy(false);
    state.setPreviewingVoice(null);
    state.setReconnectAttempt(0);
    state.resetStats();
    state.setPhase('idle');
    state.setConnection('offline');
    useConversationStore.getState().finalizeStreaming();
  }, [clearTimers]);

  const start = useCallback(async (): Promise<boolean> => {
    if (startLockRef.current) return false;
    const initial = useUiStore.getState();
    if (initial.voiceActive) return true;

    const health = initial.health;
    if (health?.accessCodeRequired && !api.hasAccessCode()) {
      requestAccess(async () => {
        await startRef.current();
      });
      return false;
    }

    startLockRef.current = true;
    const generation = ++generationRef.current;
    const alive = () => mountedRef.current && generation === generationRef.current;
    useUiStore.getState().setStarting(true);

    try {
      audioEngine.reset();
      await audioEngine.init();
      audioEngine.setVolume(useSettingsStore.getState().volume);
      const outputId = useSettingsStore.getState().outputDeviceId;
      if (outputId) {
        await audioEngine.setOutputDevice(outputId).catch(() => false);
      }
      if (!alive()) return false;

      let bootstrap: SessionBootstrap;
      const hadAccessCode = api.hasAccessCode();
      try {
        bootstrap = await api.createSession(snapshotSettings());
      } catch (error) {
        if (isAccessError(error)) {
          api.clearAccessCode();
          requestAccess(
            async () => {
              await startRef.current();
            },
            hadAccessCode
              ? 'That access code was rejected. Check it with the operator and try again.'
              : '',
          );
          return false;
        }
        throw error;
      }
      if (!alive()) {
        void api.revokeSession(bootstrap.token);
        return false;
      }

      bootstrapRef.current = bootstrap;
      useUiStore.getState().setCapabilities(bootstrap.capabilities);
      useUiStore.getState().closeAccessPrompt();
      useUiStore.getState().resetStats();

      try {
        await audioEngine.startCapture(
          useSettingsStore.getState().micDeviceId || undefined,
        );
      } catch (error) {
        void api.revokeSession(bootstrap.token);
        bootstrapRef.current = null;
        throw error;
      }
      if (!alive()) return false;

      audioEngine.setCaptureEnabled(!useUiStore.getState().micMuted);
      voiceActiveRef.current = true;
      useUiStore.getState().setVoiceActive(true);
      useUiStore.getState().setConnection('connecting');
      useUiStore.getState().setPhase('connecting');

      const client = new LiveClient({
        tokenProvider: async (forceNew) => {
          const cached = bootstrapRef.current;
          if (
            !forceNew &&
            cached &&
            cached.expiresAt - Date.now() > BOOTSTRAP_REFRESH_WINDOW_MS
          ) {
            return cached;
          }
          const next = await api.createSession(snapshotSettings());
          bootstrapRef.current = next;
          useUiStore.getState().setCapabilities(next.capabilities);
          return next;
        },
        handlers: {
          onEvent: (event: LiveServerEvent) => {
            const state = useUiStore.getState();
            switch (event.type) {
              case 'ready':
                state.setConnection('online');
                state.setReconnectAttempt(0);
                if (voiceActiveRef.current) state.setPhase('listening');
                if (event.resumed) {
                  state.pushNotice({
                    tone: 'success',
                    title: 'Context restored',
                    message: 'The voice channel resumed with the conversation intact.',
                    ttlMs: 4200,
                  });
                }
                break;
              case 'state':
                if (event.state === 'reconnecting') {
                  state.setConnection('reconnecting');
                  if (voiceActiveRef.current) state.setPhase('reconnecting');
                }
                if (event.state === 'closed' && !voiceActiveRef.current) {
                  state.setConnection('offline');
                  state.setPhase('idle');
                }
                break;
              case 'transcript': {
                useConversationStore
                  .getState()
                  .upsertTranscript(event.role, event.text, event.final, event.turnId);
                if (event.role === 'user') {
                  if (event.text.trim()) state.setPhase('listening');
                } else if (event.text.trim()) {
                  if (thinkingTimerRef.current !== null) {
                    window.clearTimeout(thinkingTimerRef.current);
                    thinkingTimerRef.current = null;
                  }
                  if (voiceActiveRef.current) state.setPhase('speaking');
                }
                break;
              }
              case 'turn_start':
                turnCompleteRef.current = false;
                break;
              case 'turn_complete':
                useConversationStore.getState().completeTurn(event.turnId);
                if (event.reason === 'complete') {
                  turnCompleteRef.current = true;
                  waitForPlayback(finishTurn);
                } else {
                  turnCompleteRef.current = false;
                  finishTurn();
                }
                break;
              case 'interrupted':
                audioEngine.flushPlayback();
                turnCompleteRef.current = false;
                if (voiceActiveRef.current) state.setPhase('listening');
                break;
              case 'usage':
                state.setStats({
                  turns: event.turns,
                  secondsUsed: event.secondsUsed,
                  tokens: event.tokens ?? null,
                });
                break;
              case 'reconnecting':
                state.setReconnectAttempt(event.attempt);
                state.setConnection('reconnecting');
                if (voiceActiveRef.current) state.setPhase('reconnecting');
                break;
              case 'error':
                if (event.fatal) break;
                if (event.code === 'HEARTBEAT_TIMEOUT') {
                  state.setConnection('reconnecting');
                  if (voiceActiveRef.current) state.setPhase('reconnecting');
                }
                state.pushNotice({
                  tone: 'warning',
                  title: 'Channel notice',
                  message: event.message,
                  ttlMs: 6000,
                });
                break;
              default:
                break;
            }
          },
          onAudio: (data) => {
            if (!voiceActiveRef.current) return;
            audioEngine.enqueuePcm(data);
            const state = useUiStore.getState();
            if (state.phase !== 'speaking') state.setPhase('speaking');
            if (thinkingTimerRef.current !== null) {
              window.clearTimeout(thinkingTimerRef.current);
              thinkingTimerRef.current = null;
            }
          },
          onStatus: (status) => {
            const state = useUiStore.getState();
            state.setConnection(status);
            if (status === 'online') {
              state.setReconnectAttempt(0);
              if (
                voiceActiveRef.current &&
                (state.phase === 'connecting' || state.phase === 'reconnecting')
              ) {
                state.setPhase('listening');
              }
            } else if (status === 'reconnecting') {
              if (voiceActiveRef.current) state.setPhase('reconnecting');
            } else if (status === 'offline' && !voiceActiveRef.current) {
              state.setPhase('idle');
            }
          },
          onLatency: (ms) => useUiStore.getState().setLatency(ms),
          onFatal: (message, code) => {
            clearTimers();
            audioEngine.flushPlayback();
            audioEngine.stopCapture();
            voiceActiveRef.current = false;
            liveRef.current = null;
            useUiStore.getState().setVoiceActive(false);
            useUiStore.getState().setPhase('error');
            useUiStore.getState().setConnection('error');
            useUiStore.getState().setReconnectAttempt(0);
            const token = bootstrapRef.current?.token;
            bootstrapRef.current = null;
            if (token) void api.revokeSession(token);
            if (code !== 'SESSION_LIMIT' && code !== 'RATE_LIMITED') {
              useConversationStore.getState().addSystemMessage(message, true);
            }
            useUiStore.getState().pushNotice({
              tone: 'error',
              title: code === 'SESSION_LIMIT' ? 'Session limit reached' : 'Uplink terminated',
              message,
              actionLabel: 'Reinitialise',
              onAction: () => retryRef.current(),
            });
          },
        },
      });

      liveRef.current = client;
      await client.connect();
      return true;
    } catch (error) {
      clearTimers();
      audioEngine.stopCapture();
      voiceActiveRef.current = false;
      liveRef.current = null;
      const state = useUiStore.getState();
      state.setVoiceActive(false);
      state.setConnection('offline');
      state.setPhase(isAccessError(error) ? 'idle' : 'error');
      if (!isAccessError(error)) {
        state.pushNotice({
          tone: 'error',
          title:
            error instanceof MicrophoneError
              ? 'Microphone unavailable'
              : 'Initialisation failed',
          message: describeError(error),
          actionLabel: 'Retry',
          onAction: () => retryRef.current(),
        });
      }
      return false;
    } finally {
      startLockRef.current = false;
      useUiStore.getState().setStarting(false);
    }
  }, [clearTimers, finishTurn, requestAccess, waitForPlayback]);

  useEffect(() => {
    startRef.current = start;
    retryRef.current = () => {
      void start();
    };
  }, [start]);

  const ensureTextToken = useCallback(async (): Promise<string> => {
    const cached = textTokenRef.current ?? bootstrapRef.current;
    if (cached && cached.expiresAt - Date.now() > 60_000) {
      textTokenRef.current = cached;
      return cached.token;
    }
    const bootstrap = await api.createSession(snapshotSettings());
    textTokenRef.current = bootstrap;
    if (!useUiStore.getState().capabilities) {
      useUiStore.getState().setCapabilities(bootstrap.capabilities);
    }
    return bootstrap.token;
  }, []);

  const sendText = useCallback(
    async (raw: string): Promise<void> => {
      const text = raw.trim();
      if (!text || textBusyRef.current) return;
      const state = useUiStore.getState();
      const conversation = useConversationStore.getState();
      conversation.finalizeStreaming();

      if (state.voiceActive && liveRef.current?.getStatus() === 'online') {
        conversation.addUserMessage(text);
        const sent = liveRef.current.sendText(text);
        if (!sent) {
          state.pushNotice({
            tone: 'warning',
            title: 'Channel busy',
            message: 'The voice uplink did not accept that directive. Try again.',
          });
          return;
        }
        turnCompleteRef.current = false;
        state.setPhase('thinking');
        thinkingTimerRef.current = window.setTimeout(() => {
          const latest = useUiStore.getState();
          if (latest.phase === 'thinking' && !audioEngine.isPlaying()) {
            latest.setPhase('listening');
          }
        }, 12_000);
        return;
      }

      textBusyRef.current = true;
      state.setTextBusy(true);
      const controller = new AbortController();
      textAbortRef.current = controller;
      conversation.addUserMessage(text);
      const messageId = conversation.beginAssistantMessage();
      useUiStore.getState().setPhase('thinking');

      try {
        const token = await ensureTextToken();
        const history = buildChatHistory(
          useConversationStore.getState().messages,
        );
        let full = '';
        await api.chatStream({
          token,
          messages: history,
          signal: controller.signal,
          onDelta: (delta) => {
            full += delta;
            useConversationStore.getState().appendToMessage(messageId, delta);
          },
        });
        useConversationStore.getState().finishMessage(messageId);

        const settings = useSettingsStore.getState();
        const latest = useUiStore.getState();
        const ttsEnabled =
          latest.capabilities?.ttsEnabled ?? latest.health?.gemini.ttsEnabled ?? false;
        if (full.trim() && settings.speakTypedReplies && ttsEnabled) {
          try {
            latest.setPhase('speaking');
            const audio = await api.tts({
              token,
              text: full,
              voice: settings.voice,
              style: 'calm, deep, confident, composed, cinematic',
              signal: controller.signal,
            });
            const duration = await audioEngine.playWavBase64(audio.audioBase64);
            await delay(Math.min(duration, 90_000) + 180, controller.signal);
          } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') throw error;
            useUiStore.getState().pushNotice({
              tone: 'warning',
              title: 'Voice narration unavailable',
              message: 'The answer was delivered in text. Audio synthesis did not complete.',
            });
          }
        }
        useUiStore.getState().setPhase('idle');
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          useConversationStore.getState().finishMessage(messageId);
          return;
        }
        if (isAccessError(error)) {
          api.clearAccessCode();
          useConversationStore.getState().finishMessage(messageId, true);
          requestAccess(
            async () => {
              await sendTextRef.current(text);
            },
            'That access code was rejected. Try again.',
          );
          useUiStore.getState().setPhase('idle');
          return;
        }
        useConversationStore.getState().finishMessage(messageId, true);
        useUiStore.getState().pushNotice({
          tone: 'error',
          title: 'Transmission failed',
          message: describeError(error),
          actionLabel: 'Retry',
          onAction: () => {
            void sendTextRef.current(text);
          },
        });
        useUiStore.getState().setPhase('idle');
      } finally {
        textBusyRef.current = false;
        if (textAbortRef.current === controller) textAbortRef.current = null;
        useUiStore.getState().setTextBusy(false);
        if (
          !useUiStore.getState().voiceActive &&
          useUiStore.getState().phase === 'thinking'
        ) {
          useUiStore.getState().setPhase('idle');
        }
      }
    },
    [ensureTextToken, requestAccess],
  );

  useEffect(() => {
    sendTextRef.current = sendText;
  }, [sendText]);

  const submitAccessCode = useCallback(async (code: string): Promise<void> => {
    const trimmed = code.trim();
    const state = useUiStore.getState();
    if (trimmed.length < 4) {
      state.setAccessError('Enter the access code configured on the server.');
      return;
    }
    api.setAccessCode(trimmed);
    state.setAccessPending(true);
    state.setAccessError('');
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    try {
      if (action) {
        await action();
      } else {
        await api.health();
      }
    } catch {
      /* the invoking action reports its own failure */
    } finally {
      const latest = useUiStore.getState();
      latest.setAccessPending(false);
      if (latest.accessPromptOpen && !latest.accessError) {
        latest.closeAccessPrompt();
      }
    }
  }, []);

  const cancelAccess = useCallback(() => {
    pendingActionRef.current = null;
    useUiStore.getState().closeAccessPrompt();
  }, []);

  const restart = useCallback(async (): Promise<void> => {
    stop();
    await new Promise((resolve) => window.setTimeout(resolve, 160));
    await start();
  }, [start, stop]);

  const toggleMute = useCallback(() => {
    const state = useUiStore.getState();
    const next = !state.micMuted;
    state.setMicMuted(next);
    audioEngine.setCaptureEnabled(!next);
    if (!next && state.voiceActive && state.phase !== 'speaking') {
      state.setPhase('listening');
    }
  }, []);

  const previewVoice = useCallback(
    async (voice: string): Promise<void> => {
      const state = useUiStore.getState();
      if (state.previewingVoice) return;
      state.setPreviewingVoice(voice);
      try {
        const token = await ensureTextToken();
        const result = await api.previewVoice(token, voice);
        const duration = await audioEngine.playWavBase64(result.audioBase64);
        await delay(Math.min(duration, 15_000) + 120);
      } catch (error) {
        if (isAccessError(error)) {
          api.clearAccessCode();
          requestAccess(
            async () => {
              await previewVoiceRef.current(voice);
            },
            'That access code was rejected. Try again.',
          );
        } else {
          useUiStore.getState().pushNotice({
            tone: 'warning',
            title: 'Audition unavailable',
            message: describeError(error),
          });
        }
      } finally {
        useUiStore.getState().setPreviewingVoice(null);
        const latest = useUiStore.getState();
        if (latest.voiceActive) latest.setPhase('listening');
        else latest.setPhase('idle');
      }
    },
    [ensureTextToken, requestAccess],
  );

  useEffect(() => {
    previewVoiceRef.current = previewVoice;
  }, [previewVoice]);

  const setInputDevice = useCallback(async (deviceId: string): Promise<void> => {
    useSettingsStore.getState().update({ micDeviceId: deviceId });
    if (!useUiStore.getState().voiceActive) return;
    try {
      await audioEngine.startCapture(deviceId || undefined);
      audioEngine.setCaptureEnabled(!useUiStore.getState().micMuted);
      useUiStore.getState().pushNotice({
        tone: 'success',
        title: 'Input channel switched',
        message: 'Microphone capture is live on the selected device.',
        ttlMs: 3200,
      });
    } catch (error) {
      useUiStore.getState().pushNotice({
        tone: 'error',
        title: 'Input switch failed',
        message: describeError(error),
      });
    }
  }, []);

  const setOutputDevice = useCallback(async (deviceId: string): Promise<void> => {
    useSettingsStore.getState().update({ outputDeviceId: deviceId });
    const ok = await audioEngine.setOutputDevice(deviceId);
    if (!ok && deviceId) {
      useUiStore.getState().pushNotice({
        tone: 'warning',
        title: 'Output routing unsupported',
        message:
          'This browser cannot route audio to a chosen output device. System default is in use.',
      });
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const state = useUiStore.getState();

    audioEngine.onAudioChunk = (chunk) => {
      liveRef.current?.sendAudio(chunk);
    };
    audioEngine.onPlaybackState = (playing) => {
      const latest = useUiStore.getState();
      if (!latest.voiceActive) return;
      if (playing) {
        if (playbackEndTimerRef.current !== null) {
          window.clearTimeout(playbackEndTimerRef.current);
          playbackEndTimerRef.current = null;
        }
        if (latest.phase !== 'speaking') latest.setPhase('speaking');
        return;
      }
      if (turnCompleteRef.current) {
        finishTurn();
        return;
      }
      if (playbackEndTimerRef.current !== null) {
        window.clearTimeout(playbackEndTimerRef.current);
      }
      playbackEndTimerRef.current = window.setTimeout(() => {
        playbackEndTimerRef.current = null;
        const current = useUiStore.getState();
        if (
          current.voiceActive &&
          current.phase === 'speaking' &&
          !audioEngine.isPlaying()
        ) {
          current.setPhase('listening');
        }
      }, 2200);
    };
    audioEngine.onBargeIn = () => {
      const latest = useUiStore.getState();
      if (!latest.voiceActive) return;
      turnCompleteRef.current = false;
      latest.setPhase('listening');
    };
    audioEngine.onSpeechEnd = () => {
      const latest = useUiStore.getState();
      if (!latest.voiceActive || latest.micMuted) return;
      if (latest.phase !== 'listening' || audioEngine.isPlaying()) return;
      latest.setPhase('thinking');
      if (thinkingTimerRef.current !== null) {
        window.clearTimeout(thinkingTimerRef.current);
      }
      thinkingTimerRef.current = window.setTimeout(() => {
        thinkingTimerRef.current = null;
        const current = useUiStore.getState();
        if (current.phase === 'thinking' && !audioEngine.isPlaying()) {
          current.setPhase('listening');
        }
      }, 12_000);
    };

    const checkHealth = async () => {
      try {
        const health = await api.health();
        const latest = useUiStore.getState();
        latest.setHealth(health);
        latest.setApiStatus('online');
      } catch {
        const latest = useUiStore.getState();
        latest.setApiStatus('offline');
      }
    };
    void checkHealth();
    const healthTimer = window.setInterval(checkHealth, 45_000);

    const onPageHide = () => {
      liveRef.current?.close();
      liveRef.current = null;
      voiceActiveRef.current = false;
      audioEngine.stopCapture();
      void audioEngine.dispose();
    };
    window.addEventListener('pagehide', onPageHide);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void checkHealth();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      window.clearInterval(healthTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      textAbortRef.current?.abort();
      textAbortRef.current = null;
      liveRef.current?.close();
      liveRef.current = null;
      voiceActiveRef.current = false;
      clearTimers();
      audioEngine.stopCapture();
      audioEngine.flushPlayback();
      audioEngine.onAudioChunk = null;
      audioEngine.onPlaybackState = null;
      audioEngine.onBargeIn = null;
      audioEngine.onSpeechEnd = null;
      state.setVoiceActive(false);
      state.setConnection('offline');
    };
  }, [clearTimers, finishTurn]);

  return {
    start,
    stop,
    restart,
    toggleMute,
    sendText,
    submitAccessCode,
    cancelAccess,
    previewVoice,
    setInputDevice,
    setOutputDevice,
    clearConversation: () => useConversationStore.getState().clear(),
  };
}
