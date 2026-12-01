import { z } from 'zod';
import { config as loadDotenv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomSecret } from '../utils/crypto.js';

// Locate backend/.env whether running from src or dist.
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
loadDotenv({ path: path.join(backendRoot, '.env'), quiet: true });

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined || value === '') return fallback;
      return value === 'true' || value === '1';
    });

const RawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  HOST: z.string().min(1).default('0.0.0.0'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),

  GEMINI_API_KEY: z.string().trim().default(''),
  GEMINI_LIVE_MODEL: z.string().trim().default('gemini-3.8-live'),
  GEMINI_TEXT_MODEL: z.string().trim().default('gemini-3.8-flash'),
  GEMINI_TEXT_FALLBACK_MODEL: z.string().trim().default('gemini-3.5-flash'),
  GEMINI_TTS_MODEL: z.string().trim().default('gemini-3.8-flash-tts'),
  DEFAULT_VOICE: z.string().trim().default('Charon'),
  ENABLE_TTS: bool(true),

  SESSION_SECRET: z.string().default(''),
  SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(86400).default(3600),
  SESSION_MAX_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  SESSION_MAX_TURNS: z.coerce.number().int().min(1).max(1000).default(60),
  SESSION_MAX_REQUESTS: z.coerce.number().int().min(1).max(5000).default(220),
  SESSION_MAX_AUDIO_BYTES: z.coerce
    .number()
    .int()
    .min(1_000_000)
    .max(512 * 1024 * 1024)
    .default(32 * 1024 * 1024),

  ACCESS_CODE: z.string().default(''),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  SERVE_FRONTEND: bool(false),
  FRONTEND_DIST: z.string().default('../frontend/dist'),

  // Injected by Render for every web service. It lets a single-service deploy
  // allow its own generated https://*.onrender.com origin without hardcoding it.
  RENDER_EXTERNAL_URL: z.string().trim().optional(),
});

export type AppConfig = {
  nodeEnv: 'development' | 'production' | 'test';
  isProduction: boolean;
  isTest: boolean;
  port: number;
  host: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error' | 'silent';
  trustProxy: number;
  gemini: {
    apiKey: string;
    liveModel: string;
    textModel: string;
    textFallbackModel: string;
    ttsModel: string;
    defaultVoice: string;
    ttsEnabled: boolean;
    configured: boolean;
  };
  security: {
    sessionSecret: string;
    sessionTtlSeconds: number;
    maxSeconds: number;
    maxTurns: number;
    maxRequests: number;
    maxAudioBytes: number;
    accessCode: string;
    accessCodeRequired: boolean;
    corsOrigins: string[];
  };
  serveFrontend: boolean;
  frontendDist: string;
};

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = RawEnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const raw = parsed.data;
  const isProduction = raw.NODE_ENV === 'production';

  let sessionSecret = raw.SESSION_SECRET.trim();
  if (!sessionSecret) {
    if (isProduction) {
      throw new Error('SESSION_SECRET must be set to a long random value in production.');
    }
    sessionSecret = randomSecret(32);
    if (raw.NODE_ENV !== 'test') {
      console.warn(
        '[config] SESSION_SECRET is not set — using an ephemeral secret (sessions reset on restart).',
      );
    }
  }
  if (isProduction && sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters in production.');
  }
  if (isProduction && !raw.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required in production.');
  }

  const corsOrigins = raw.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  // A Render web service is served from a URL only known at runtime. Trusting
  // that exact origin keeps the single-service deployment same-origin-secure
  // without weakening the check to "*" or requiring the URL before first boot.
  if (isProduction && raw.RENDER_EXTERNAL_URL) {
    try {
      const renderOrigin = new URL(raw.RENDER_EXTERNAL_URL).origin;
      if (!corsOrigins.includes(renderOrigin)) corsOrigins.push(renderOrigin);
    } catch {
      // A malformed platform value must not prevent startup; CORS_ORIGINS still
      // applies and the misconfiguration will surface as a 403.
    }
  }

  if (corsOrigins.includes('*') && isProduction) {
    throw new Error('CORS_ORIGINS cannot be "*" in production. List explicit origins.');
  }

  return {
    nodeEnv: raw.NODE_ENV,
    isProduction,
    isTest: raw.NODE_ENV === 'test',
    port: raw.PORT,
    host: raw.HOST,
    logLevel: raw.LOG_LEVEL,
    trustProxy: raw.TRUST_PROXY,
    gemini: {
      apiKey: raw.GEMINI_API_KEY,
      liveModel: raw.GEMINI_LIVE_MODEL,
      textModel: raw.GEMINI_TEXT_MODEL,
      textFallbackModel: raw.GEMINI_TEXT_FALLBACK_MODEL,
      ttsModel: raw.GEMINI_TTS_MODEL,
      defaultVoice: raw.DEFAULT_VOICE,
      ttsEnabled: raw.ENABLE_TTS,
      configured: Boolean(raw.GEMINI_API_KEY),
    },
    security: {
      sessionSecret,
      sessionTtlSeconds: raw.SESSION_TTL_SECONDS,
      maxSeconds: raw.SESSION_MAX_SECONDS,
      maxTurns: raw.SESSION_MAX_TURNS,
      maxRequests: raw.SESSION_MAX_REQUESTS,
      maxAudioBytes: raw.SESSION_MAX_AUDIO_BYTES,
      accessCode: raw.ACCESS_CODE,
      accessCodeRequired: Boolean(raw.ACCESS_CODE),
      corsOrigins,
    },
    serveFrontend: raw.SERVE_FRONTEND,
    frontendDist: path.resolve(backendRoot, raw.FRONTEND_DIST),
  };
}

export const env: AppConfig = loadConfig();
