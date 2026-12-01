import {
  EndSensitivity,
  GoogleGenAI,
  Modality,
  StartSensitivity,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import { env, type AppConfig } from '../config/env.js';
import type { SessionConfig } from '../types/protocol.js';
import { AppError, mapGeminiError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { buildSystemInstruction, buildTextSystemInstruction, buildTtsStyle } from './promptService.js';
import type { ChatRequestInput } from '../validators/schemas.js';

export interface LiveCallbacks {
  onopen?: () => void;
  onmessage: (message: LiveServerMessage) => void;
  onerror: (error: Error) => void;
  onclose: (event: { reason?: string; code?: number }) => void;
}

export interface GeminiStatus {
  configured: boolean;
  reachable: boolean;
  model: string;
  latencyMs: number | null;
  error?: string;
}

const GEMINI_REST_BASE = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * Single server-side gateway to Gemini. The permanent API key exists only in
 * this process; it is never serialised into a response, log or browser bundle.
 */
export class GeminiService {
  private client: GoogleGenAI | null = null;
  private statusCache: { at: number; value: GeminiStatus } | null = null;

  constructor(private readonly config: AppConfig = env) {}

  private get ai(): GoogleGenAI {
    if (!this.config.gemini.apiKey) {
      throw new AppError('GEMINI_NOT_CONFIGURED', 'The AI service is not configured on the server.', {
        status: 503,
      });
    }
    if (!this.client) {
      this.client = new GoogleGenAI({
        apiKey: this.config.gemini.apiKey,
        // One attempt per call. The SDK default of five can hold a request for
        // minutes during a provider incident; recovery is handled explicitly by
        // the text-model fallback and by the client's reconnect loop.
        httpOptions: {
          apiVersion: 'v1beta',
          retryOptions: { attempts: 1 },
        },
      });
    }
    return this.client;
  }

  isConfigured(): boolean {
    return Boolean(this.config.gemini.apiKey);
  }

  async connectLive(
    settings: SessionConfig,
    callbacks: LiveCallbacks,
    resumeHandle?: string,
  ): Promise<Session> {
    if (!this.isConfigured()) {
      throw new AppError('GEMINI_NOT_CONFIGURED', 'The AI service is not configured on the server.', {
        status: 503,
      });
    }

    // Pin the synthesis language when the operator chose one. Without it the
    // native-audio model sometimes renders Hindi with an English accent; for
    // auto/Hinglish we leave it unset so the model mirrors the speaker.
    const speechLanguage =
      settings.language === 'hi-IN'
        ? 'hi-IN'
        : settings.language === 'en-IN'
          ? 'en-IN'
          : undefined;

    const config = {
      responseModalities: [Modality.AUDIO],
      temperature: 0.9,
      topP: 0.95,
      speechConfig: {
        ...(speechLanguage ? { languageCode: speechLanguage } : {}),
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: settings.voice },
        },
      },
      systemInstruction: { parts: [{ text: buildSystemInstruction(settings) }] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      realtimeInputConfig: {
        automaticActivityDetection: {
          // Hybrid VAD: server detects speech start robustly; the client may
          // finalise with audioStreamEnd for lower latency.
          startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
          endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
          prefixPaddingMs: 300,
          silenceDurationMs: 700,
        },
      },
      contextWindowCompression: {
        triggerTokens: '32000',
        slidingWindow: { targetTokens: '16000' },
      },
      sessionResumption: resumeHandle ? { handle: resumeHandle } : {},
    };

    try {
      return await this.ai.live.connect({
        model: this.config.gemini.liveModel,
        config,
        callbacks: {
          onopen: callbacks.onopen,
          onmessage: callbacks.onmessage,
          onerror: (event) => {
            logger.error('Gemini Live upstream error', { message: event?.message });
            callbacks.onerror(new Error(event?.message ?? 'Gemini Live socket error'));
          },
          onclose: (event) => callbacks.onclose(event),
        },
      });
    } catch (error) {
      const mapped = mapGeminiError(error);
      logger.error('Failed to open Gemini Live session', {
        code: mapped.code,
        detail: error instanceof Error ? error.message : String(error),
      });
      throw mapped;
    }
  }

  async *streamText(
    settings: SessionConfig,
    chat: ChatRequestInput,
  ): AsyncGenerator<string, void, void> {
    const contents = chat.messages.map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }],
    }));
    const maxOutputTokens =
      settings.responseStyle === 'concise' ? 500 : settings.responseStyle === 'detailed' ? 2200 : 1100;

    // Try the preferred model first, then a lighter fallback when the provider
    // reports temporary unavailability/quota before any text was emitted. A
    // mid-stream failure is never replayed, which would duplicate output.
    const models = Array.from(
      new Set(
        [this.config.gemini.textModel, this.config.gemini.textFallbackModel].filter(Boolean),
      ),
    );
    let lastError: AppError | null = null;

    for (let index = 0; index < models.length; index += 1) {
      const model = models[index];
      let emitted = false;
      // Watchdog rather than a blanket request timeout: the first token gets a
      // deadline, and every later token re-arms a short stall window instead of
      // cutting a long reply off. The preferred model is given a short leash so
      // a hung endpoint cannot delay the fallback; the fallback gets the full
      // window because it is the last line of defence.
      const firstTokenTimeout = models.length > 1 && index === 0 ? 15_000 : 90_000;
      const controller = new AbortController();
      let watchdog = setTimeout(() => controller.abort(), firstTokenTimeout);
      const armWatchdog = (ms: number) => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => controller.abort(), ms);
      };
      try {
        const stream = await this.ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction: { parts: [{ text: buildTextSystemInstruction(settings) }] },
            temperature: 0.9,
            topP: 0.95,
            maxOutputTokens,
            abortSignal: controller.signal,
            // No SDK retry: the next model in the list is the retry, and it
            // preserves prompt appearance of the reply.
            httpOptions: { retryOptions: { attempts: 1 } },
          },
        });
        for await (const chunk of stream) {
          const text = chunk.text;
          if (text) {
            emitted = true;
            armWatchdog(30_000);
            yield text;
          }
        }
        if (!emitted) {
          // A 200 with no text is not an answer. Treat it as an outage so the
          // next model gets a turn, instead of ending the SSE stream silently
          // and leaving the operator staring at an empty reply.
          lastError = new AppError(
            'GEMINI_UNAVAILABLE',
            'The AI service returned an empty answer. Retry when the channel settles.',
            { status: 503, retryable: true },
          );
          logger.warn('Gemini text stream returned no text', {
            model,
            remainingModels: models.length - index - 1,
          });
          continue;
        }
        return;
      } catch (error) {
        const mapped = mapGeminiError(error);
        const canFallback =
          !emitted &&
          index < models.length - 1 &&
          (mapped.code === 'GEMINI_UNAVAILABLE' ||
            mapped.code === 'GEMINI_QUOTA' ||
            mapped.code === 'GEMINI_MODEL');
        logger.error('Gemini text stream failed', {
          model,
          code: mapped.code,
          fallback: canFallback,
          detail: error instanceof Error ? error.message : String(error),
        });
        if (!canFallback) throw mapped;
        lastError = mapped;
      } finally {
        clearTimeout(watchdog);
      }
    }

    throw (
      lastError ??
      new AppError('GEMINI_UNAVAILABLE', 'The AI service is temporarily unavailable.', {
        status: 503,
        retryable: true,
      })
    );
  }

  /**
   * Gemini 3.8 Flash TTS via the Interactions API. Returns a complete WAV
   * (base64) for typed replies and voice audition.
   */
  async synthesise(
    text: string,
    voice: string,
    style?: string,
  ): Promise<{ audioBase64: string; mimeType: string }> {
    if (!this.config.gemini.ttsEnabled) {
      throw new AppError('INVALID_REQUEST', 'Voice synthesis is disabled on this server.', {
        status: 403,
      });
    }
    // Devanagari text is spoken with an Indian Hindi delivery; the voice model
    // otherwise leans English on names such as Aditya, Darbhanga and Bihar.
    const styleHint = [
      style,
      /[\u0900-\u097F]/.test(text) ? 'natural Indian Hindi pronunciation, no English accent' : '',
    ]
      .filter(Boolean)
      .join(', ');
    try {
      const interaction = await this.ai.interactions.create({
        model: this.config.gemini.ttsModel,
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text,
                annotations: [{ type: 'speech_metadata', style: buildTtsStyle(styleHint || undefined) }],
              },
            ],
          },
        ],
        response_format: { type: 'audio', mime_type: 'audio/wav' },
        generation_config: { speech_config: [{ voice }] },
        store: false,
      });

      const audioBase64 = interaction.output_audio?.data;
      if (!audioBase64) {
        throw new AppError(
          'GEMINI_INVALID_RESPONSE',
          'The voice synthesis service returned no audio.',
          { status: 502, retryable: true },
        );
      }
      return { audioBase64, mimeType: interaction.output_audio?.mime_type ?? 'audio/wav' };
    } catch (error) {
      const mapped = mapGeminiError(error);
      logger.error('Gemini TTS failed', {
        code: mapped.code,
        detail: error instanceof Error ? error.message : String(error),
      });
      throw mapped;
    }
  }

  /** Cached, non-secret provider probe used by Settings → API status. */
  async getStatus(force = false): Promise<GeminiStatus> {
    const now = Date.now();
    if (!force && this.statusCache && now - this.statusCache.at < 60_000) {
      return this.statusCache.value;
    }
    const value: GeminiStatus = {
      configured: this.isConfigured(),
      reachable: false,
      model: this.config.gemini.liveModel,
      latencyMs: null,
    };
    if (!this.isConfigured()) {
      this.statusCache = { at: now, value };
      return value;
    }

    const started = Date.now();
    try {
      const response = await fetch(
        `${GEMINI_REST_BASE}/models/${encodeURIComponent(this.config.gemini.liveModel)}`,
        {
          headers: { 'x-goog-api-key': this.config.gemini.apiKey },
          signal: AbortSignal.timeout(6000),
        },
      );
      value.latencyMs = Date.now() - started;
      if (response.ok) {
        value.reachable = true;
      } else {
        value.error =
          response.status === 401 || response.status === 403
            ? 'Credential rejected.'
            : response.status === 404
              ? 'Configured Live model not found.'
              : `Provider returned ${response.status}.`;
      }
    } catch {
      value.error = 'Provider unreachable.';
    }
    this.statusCache = { at: now, value };
    return value;
  }
}

export const geminiService = new GeminiService();
