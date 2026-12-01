import type { LiveServerMessage, Session } from '@google/genai';
import { WebSocket } from 'ws';
import type { AppConfig } from '../config/env.js';
import type { LiveServerEvent } from '../types/protocol.js';
import { AppError, mapGeminiError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import type { GeminiService } from './geminiService.js';
import type { SessionRecord, SessionStore } from './sessionService.js';

const SETUP_TIMEOUT_MS = 20_000;
const RECONNECT_DELAYS = [700, 1600, 3200, 6000];
const MAX_BUFFERED_AUDIO_BYTES = 1_500_000;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Bridges one authenticated browser WebSocket to one Gemini Live session.
 * Owns transcript assembly, quota enforcement, resumption and clean teardown.
 */
export class LiveRelay {
  private upstream: Session | null = null;
  private generation = 0;
  private ready = false;
  private closed = false;
  private cleanedUp = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private usageTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private resumeHandle: string | undefined;
  private audioBuffer: Buffer[] = [];
  private bufferedAudioBytes = 0;
  private queuedTexts: string[] = [];
  private turnCounter = 0;
  private activeTurnId: string | null = null;
  private userText = '';
  private modelText = '';
  private modelStarted = false;
  private lastUsageTick = Date.now();
  private audioWindowStart = Date.now();
  private audioFrameCount = 0;
  private tokens = 0;

  constructor(
    private readonly ws: WebSocket,
    private readonly record: SessionRecord,
    private readonly deps: { gemini: GeminiService; store: SessionStore; config: AppConfig },
  ) {}

  async start(): Promise<void> {
    try {
      this.deps.store.assertCanStart(this.record);
      this.deps.store.connect(this.record);
      this.send({ type: 'state', state: 'connecting' });
      this.lastUsageTick = Date.now();
      await this.openUpstream(false);
      this.usageTimer = setInterval(() => this.tickUsage(), 15_000);
      this.usageTimer.unref?.();
    } catch (error) {
      const mapped = mapGeminiError(error);
      logger.error('Live relay failed to start', { code: mapped.code });
      this.fail(mapped);
    }
  }

  private async openUpstream(resume: boolean): Promise<void> {
    const generation = ++this.generation;
    this.ready = false;
    const setup = deferred<void>();
    // A late onclose can reject `setup` after the open path already threw; the
    // catch below observes the error, so this rejection must not surface as an
    // unhandled promise rejection and take down the process.
    void setup.promise.catch(() => undefined);
    const setupTimer = setTimeout(() => {
      setup.reject(
        new AppError('GEMINI_UNAVAILABLE', 'The AI voice uplink timed out.', {
          status: 503,
          retryable: true,
        }),
      );
    }, SETUP_TIMEOUT_MS);

    try {
      const upstream = await this.deps.gemini.connectLive(
        this.record.settings,
        {
          onmessage: (message: LiveServerMessage) => {
            if (generation !== this.generation) return;
            if (message.setupComplete) {
              this.ready = true;
              this.onSetupComplete(resume);
              setup.resolve();
            }
            this.handleServerMessage(message);
          },
          onerror: (error: Error) => {
            if (generation !== this.generation) return;
            logger.warn('Live upstream reported an error', { message: error?.message });
          },
          onclose: (event: { reason?: string; code?: number }) => {
            if (generation !== this.generation) return;
            setup.reject(
              new AppError('GEMINI_UNAVAILABLE', 'The AI voice uplink closed unexpectedly.', {
                status: 503,
                retryable: true,
              }),
            );
            this.onUpstreamClose(event.reason);
          },
        },
        resume ? this.resumeHandle : undefined,
      );
      if (generation !== this.generation) {
        upstream.close();
        return;
      }
      this.upstream = upstream;
      await setup.promise;
    } catch (error) {
      clearTimeout(setupTimer);
      if (generation !== this.generation || this.closed) return;
      const raw = error instanceof Error ? error.message : String(error);
      // Resumption handles expire. Google answers with a 1008 close ("session
      // not found or expired") instead of a retryable status, so retry once
      // without the handle rather than reporting a model error to the user.
      if (resume && /session not found|not found or expired|1008/i.test(raw)) {
        logger.warn('Live resume handle rejected; opening a fresh voice session');
        this.resumeHandle = undefined;
        await this.openUpstream(false);
        return;
      }
      throw mapGeminiError(error);
    } finally {
      clearTimeout(setupTimer);
    }
  }

  private onSetupComplete(resumed: boolean): void {
    this.reconnectAttempt = 0;
    this.send({
      type: 'ready',
      sessionId: this.record.id,
      model: this.deps.config.gemini.liveModel,
      voice: this.record.settings.voice,
      inputSampleRate: 16000,
      outputSampleRate: 24000,
      resumed,
      limits: {
        maxSeconds: this.deps.config.security.maxSeconds,
        maxTurns: this.deps.config.security.maxTurns,
      },
    });
    this.send({ type: 'state', state: 'ready' });

    for (const audio of this.audioBuffer.splice(0)) this.forwardAudio(audio);
    this.bufferedAudioBytes = 0;
    for (const text of this.queuedTexts.splice(0)) this.forwardText(text);
  }

  private handleServerMessage(message: LiveServerMessage): void {
    if (message.usageMetadata?.totalTokenCount) {
      this.tokens = Math.max(this.tokens, message.usageMetadata.totalTokenCount);
    }
    if (message.goAway) {
      logger.info('Gemini Live sent goAway; resuming session', {
        timeLeft: message.goAway.timeLeft,
      });
      this.scheduleReconnect('upstream_restart');
      return;
    }
    if (message.sessionResumptionUpdate?.resumable && message.sessionResumptionUpdate.newHandle) {
      this.resumeHandle = message.sessionResumptionUpdate.newHandle;
    }

    const content = message.serverContent;
    if (!content) return;

    if (content.interrupted) {
      this.onInterrupted();
    }

    const interim = content.interimInputTranscription?.text;
    if (interim) {
      this.userText = interim;
      this.emitTranscript('user', this.userText, false);
    }
    const finalInput = content.inputTranscription?.text;
    if (finalInput) {
      this.userText = finalInput;
      this.emitTranscript('user', this.userText, false);
    }

    const output = content.outputTranscription?.text;
    if (output) {
      this.modelText += output;
      this.modelStarted = true;
      this.emitTranscript('model', this.modelText, false);
    }

    if (content.modelTurn?.parts) {
      for (const part of content.modelTurn.parts) {
        if (!part.inlineData?.data) continue;
        this.modelStarted = true;
        this.ensureTurn();
        const audio = Buffer.from(part.inlineData.data, 'base64');
        if (audio.length > 0) this.sendBinary(audio);
      }
    }

    if (content.generationComplete && this.modelStarted) {
      // Audio may still be playing client-side; turnComplete follows.
    }

    if (content.turnComplete) {
      this.completeTurn('complete');
    }
  }

  private ensureTurn(): string {
    if (!this.activeTurnId) {
      this.activeTurnId = `t${++this.turnCounter}`;
      this.userText = '';
      this.modelText = '';
      this.modelStarted = false;
      this.send({ type: 'turn_start', turnId: this.activeTurnId });
    }
    return this.activeTurnId;
  }

  private emitTranscript(role: 'user' | 'model', text: string, final: boolean): void {
    const turnId = this.ensureTurn();
    this.send({ type: 'transcript', role, text, final, turnId });
  }

  private completeTurn(reason: 'complete' | 'interrupted'): void {
    if (!this.activeTurnId) return;
    const turnId = this.activeTurnId;
    if (this.userText.trim()) {
      this.send({ type: 'transcript', role: 'user', text: this.userText, final: true, turnId });
    }
    if (this.modelText.trim()) {
      this.send({ type: 'transcript', role: 'model', text: this.modelText, final: true, turnId });
    }
    this.send({ type: 'turn_complete', turnId, reason });
    try {
      this.deps.store.recordTurn(this.record);
    } catch (error) {
      this.fail(mapGeminiError(error));
      return;
    }
    this.resetTurn();
    this.emitUsage();
  }

  private onInterrupted(): void {
    this.send({ type: 'interrupted' });
    if (this.activeTurnId) {
      this.completeTurn('interrupted');
    }
  }

  private resetTurn(): void {
    this.activeTurnId = null;
    this.userText = '';
    this.modelText = '';
    this.modelStarted = false;
  }

  handleAudio(audio: Buffer): void {
    if (this.closed) return;
    if (audio.length === 0 || audio.length > 128_000) return;
    const now = Date.now();
    if (now - this.audioWindowStart > 1000) {
      this.audioWindowStart = now;
      this.audioFrameCount = 0;
    }
    if (++this.audioFrameCount > 40) {
      this.sendError('INVALID_REQUEST', 'Audio is arriving too quickly.', false);
      return;
    }

    try {
      this.deps.store.recordAudio(this.record, audio.length);
    } catch (error) {
      this.fail(mapGeminiError(error));
      return;
    }

    if (!this.ready) {
      if (this.bufferedAudioBytes + audio.length > MAX_BUFFERED_AUDIO_BYTES) {
        this.audioBuffer.shift();
      }
      this.bufferedAudioBytes += audio.length;
      this.audioBuffer.push(audio);
      if (this.audioBuffer.length > 200) this.audioBuffer.shift();
      return;
    }
    this.forwardAudio(audio);
  }

  private forwardAudio(audio: Buffer): void {
    if (!this.upstream || !this.ready) return;
    try {
      this.upstream.sendRealtimeInput({
        audio: { data: audio.toString('base64'), mimeType: 'audio/pcm;rate=16000' },
      });
    } catch (error) {
      logger.warn('Failed to forward microphone audio', {
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  handleAudioStreamEnd(): void {
    if (!this.upstream || !this.ready) return;
    try {
      this.upstream.sendRealtimeInput({ audioStreamEnd: true });
    } catch {
      // The reconnect path will resynchronise.
    }
  }

  handleText(text: string): void {
    if (this.closed) return;
    try {
      this.deps.store.recordRequest(this.record);
    } catch (error) {
      this.fail(mapGeminiError(error));
      return;
    }
    this.resetTurn();
    if (!this.ready || !this.upstream) {
      this.queuedTexts.push(text);
      if (this.queuedTexts.length > 20) this.queuedTexts.shift();
      return;
    }
    this.forwardText(text);
  }

  private forwardText(text: string): void {
    if (!this.upstream || !this.ready) return;
    try {
      this.upstream.sendRealtimeInput({ text });
    } catch (error) {
      logger.warn('Failed to forward typed input', {
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  handlePing(t?: number): void {
    this.send({ type: 'pong', t: typeof t === 'number' ? t : Date.now() });
  }

  private tickUsage(): void {
    if (this.closed) return;
    const now = Date.now();
    const delta = Math.max(0, Math.round((now - this.lastUsageTick) / 1000));
    this.lastUsageTick = now;
    try {
      this.deps.store.recordSeconds(this.record, delta);
    } catch {
      /* handled below */
    }
    this.emitUsage();
    if (this.record.usage.seconds >= this.deps.config.security.maxSeconds) {
      this.fail(
        new AppError('SESSION_LIMIT', 'Voice-time limit reached. Start a new session to continue.', {
          status: 429,
        }),
      );
    }
  }

  private emitUsage(): void {
    this.send({
      type: 'usage',
      turns: this.record.usage.turns,
      secondsUsed: Math.round(this.record.usage.seconds),
      requests: this.record.usage.requests,
      tokens: this.tokens || undefined,
    });
  }

  private onUpstreamClose(reason?: string): void {
    if (this.closed) return;
    this.ready = false;
    logger.warn('Gemini Live upstream closed', { reason });
    if (!this.resumeHandle) {
      this.fail(
        new AppError('GEMINI_UNAVAILABLE', 'The AI voice uplink was lost. Reinitialising.', {
          status: 503,
          retryable: true,
        }),
        true,
      );
      return;
    }
    this.scheduleReconnect('network');
  }

  private scheduleReconnect(reason: 'network' | 'upstream_restart'): void {
    if (this.closed || this.reconnectTimer) return;
    if (this.reconnectAttempt >= RECONNECT_DELAYS.length) {
      this.fail(
        new AppError(
          'UPSTREAM_ERROR',
          'S.A.I.R.O. could not restore the voice uplink. Reinitialise to continue.',
          { status: 503, retryable: true },
        ),
        true,
      );
      return;
    }
    const delayMs = RECONNECT_DELAYS[this.reconnectAttempt] ?? 6000;
    this.reconnectAttempt += 1;
    if (this.activeTurnId) this.completeTurn('interrupted');
    this.send({
      type: 'reconnecting',
      attempt: this.reconnectAttempt,
      delayMs,
      message:
        reason === 'upstream_restart' ? 'Rotating the voice channel.' : 'Restoring the voice uplink.',
    });
    this.send({ type: 'state', state: 'reconnecting' });

    const stale = this.upstream;
    this.upstream = null;
    this.ready = false;
    this.generation += 1;
    try {
      stale?.close();
    } catch {
      /* noop */
    }

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.closed) return;
      try {
        await this.openUpstream(true);
      } catch (error) {
        const mapped = mapGeminiError(error);
        if (mapped.retryable) {
          this.scheduleReconnect('network');
        } else {
          this.fail(mapped, true);
        }
      }
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private send(event: LiveServerEvent): void {
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(event));
    } catch {
      /* socket is being torn down */
    }
  }

  private sendBinary(audio: Buffer): void {
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.ws.bufferedAmount > 8_000_000) {
      logger.warn('Client backpressure exceeded; closing overloaded socket');
      this.terminate();
      return;
    }
    this.ws.send(audio, { binary: true });
  }

  private sendError(code: string, message: string, retryable: boolean): void {
    this.send({ type: 'error', code, message, retryable, fatal: false });
  }

  private fail(error: AppError, closeClient = true): void {
    if (this.closed) return;
    this.send({
      type: 'error',
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      fatal: closeClient,
    });
    if (closeClient) this.terminate(error.code === 'SESSION_LIMIT' ? 4008 : 1011);
  }

  private terminate(code = 1000): void {
    this.cleanup();
    if (this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.close(code, 'S.A.I.R.O. uplink closed');
      } catch {
        this.ws.terminate();
      }
    }
  }

  close(): void {
    if (this.closed) return;
    this.cleanup();
  }

  private cleanup(): void {
    if (this.cleanedUp) return;
    this.cleanedUp = true;
    this.closed = true;
    this.generation += 1;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.usageTimer) clearInterval(this.usageTimer);
    this.reconnectTimer = null;
    this.usageTimer = null;

    const remaining = Math.max(0, Math.round((Date.now() - this.lastUsageTick) / 1000));
    if (remaining > 0) this.deps.store.recordSeconds(this.record, remaining);

    try {
      this.upstream?.close();
    } catch {
      /* noop */
    }
    this.upstream = null;
    this.audioBuffer = [];
    this.queuedTexts = [];
    this.deps.store.disconnect(this.record);
  }
}
