import type { Request, Response } from 'express';
import type { AppConfig } from '../config/env.js';
import { PERSONA_PRESETS } from '../config/personas.js';
import { VOICE_CATALOG, resolveDefaultVoice } from '../config/voices.js';
import type { GeminiService } from '../services/geminiService.js';
import type { PublicCapabilities } from '../types/protocol.js';

const startedAt = Date.now();

export function buildCapabilities(config: AppConfig): PublicCapabilities {
  return {
    liveModel: config.gemini.liveModel,
    textModel: config.gemini.textModel,
    ttsEnabled: config.gemini.ttsEnabled,
    accessCodeRequired: config.security.accessCodeRequired,
    voices: VOICE_CATALOG,
    defaultVoice: resolveDefaultVoice(),
    limits: {
      maxSeconds: config.security.maxSeconds,
      maxTurns: config.security.maxTurns,
      maxAudioBytes: config.security.maxAudioBytes,
      sessionTtlSeconds: config.security.sessionTtlSeconds,
    },
  };
}

export function createHealthController(config: AppConfig, gemini: GeminiService) {
  return {
    health(_req: Request, res: Response): void {
      res.json({
        status: 'ok',
        service: 'sairo-backend',
        version: process.env.npm_package_version ?? '1.0.0',
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        gemini: {
          configured: gemini.isConfigured(),
          liveModel: config.gemini.liveModel,
          textModel: config.gemini.textModel,
          ttsEnabled: config.gemini.ttsEnabled,
        },
        accessCodeRequired: config.security.accessCodeRequired,
        websocket: '/ws/live',
        time: new Date().toISOString(),
      });
    },

    async geminiHealth(_req: Request, res: Response): Promise<void> {
      const status = await gemini.getStatus(true);
      res.status(status.reachable ? 200 : status.configured ? 502 : 503).json({
        status: status.reachable ? 'ok' : 'degraded',
        gemini: status,
      });
    },
  };
}

export function createVoicesController() {
  return {
    list(_req: Request, res: Response): void {
      res.json({
        voices: VOICE_CATALOG,
        personas: PERSONA_PRESETS.map(({ id, label, description }) => ({ id, label, description })),
        defaultVoice: resolveDefaultVoice(),
      });
    },
  };
}
