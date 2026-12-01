import { createSessionId, safeCompare, signSessionToken, verifySessionToken } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import type { AppConfig } from '../config/env.js';
import type { SessionConfig } from '../types/protocol.js';
import type { SessionSettingsInput } from '../validators/schemas.js';
import { resolveDefaultVoice } from '../config/voices.js';

export interface SessionUsage {
  seconds: number;
  requests: number;
  audioBytes: number;
  turns: number;
  tokens: number;
}

export interface SessionRecord {
  id: string;
  ip: string;
  createdAt: number;
  expiresAt: number;
  settings: SessionConfig;
  usage: SessionUsage;
  connections: number;
  revoked: boolean;
}

export interface IssuedSession {
  token: string;
  expiresAt: number;
  session: SessionRecord;
}

export function normaliseSettings(input: SessionSettingsInput | undefined): SessionConfig {
  return {
    voice: input?.voice ?? resolveDefaultVoice(),
    persona: input?.persona ?? 'strategist',
    customPersona: input?.customPersona?.trim() || undefined,
    language: input?.language ?? 'auto',
    responseStyle: input?.responseStyle ?? 'balanced',
    memory: (input?.memory ?? []).map((entry) => entry.trim()).filter(Boolean).slice(0, 12),
    userName: input?.userName?.trim() || undefined,
  };
}

/**
 * In-memory session and quota registry.
 *
 * Sessions are short-lived capabilities, not user accounts. For a horizontally
 * scaled deployment, replace this with a shared store (e.g. Redis) keyed by
 * session id — the interface is intentionally small.
 */
export class SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly config: AppConfig) {
    this.cleanupTimer = setInterval(() => this.cleanup(), 60_000);
    this.cleanupTimer.unref?.();
  }

  private checkAccessCode(code: string | undefined): void {
    if (!this.config.security.accessCodeRequired) return;
    if (!code || !safeCompare(code, this.config.security.accessCode)) {
      throw new AppError(
        'ACCESS_CODE_REQUIRED',
        this.config.security.accessCode ? 'A valid access code is required.' : 'Access denied.',
        { status: 401 },
      );
    }
  }

  create(ip: string, settingsInput?: SessionSettingsInput, accessCode?: string): IssuedSession {
    this.checkAccessCode(accessCode);
    this.cleanup();

    const now = Date.now();
    const ttlMs = this.config.security.sessionTtlSeconds * 1000;
    const session: SessionRecord = {
      id: createSessionId(),
      ip,
      createdAt: now,
      expiresAt: now + ttlMs,
      settings: normaliseSettings(settingsInput),
      usage: { seconds: 0, requests: 0, audioBytes: 0, turns: 0, tokens: 0 },
      connections: 0,
      revoked: false,
    };
    this.sessions.set(session.id, session);

    const token = signSessionToken(
      { sid: session.id, iat: Math.floor(now / 1000), exp: Math.floor(session.expiresAt / 1000), v: 1 },
      this.config.security.sessionSecret,
    );
    return { token, expiresAt: session.expiresAt, session };
  }

  verify(token: string | undefined): SessionRecord {
    if (!token) throw new AppError('UNAUTHORIZED', 'A session token is required.', { status: 401 });
    const payload = verifySessionToken(token, this.config.security.sessionSecret);
    if (!payload) {
      throw new AppError('SESSION_EXPIRED', 'Your session has expired. Reinitialise the uplink.', {
        status: 401,
        retryable: true,
      });
    }
    const session = this.sessions.get(payload.sid);
    if (!session || session.revoked || session.expiresAt <= Date.now()) {
      throw new AppError('SESSION_EXPIRED', 'Your session has expired. Reinitialise the uplink.', {
        status: 401,
        retryable: true,
      });
    }
    return session;
  }

  connect(session: SessionRecord): void {
    if (session.connections >= 2) {
      throw new AppError(
        'SESSION_LIMIT',
        'Too many simultaneous live connections for this session. Close the other tab and retry.',
        { status: 429, retryable: true },
      );
    }
    this.touch(session);
    session.connections += 1;
  }

  disconnect(session: SessionRecord): void {
    session.connections = Math.max(0, session.connections - 1);
  }

  assertCanStart(session: SessionRecord): void {
    this.touch(session);
    if (session.usage.seconds >= this.config.security.maxSeconds) {
      throw new AppError(
        'SESSION_LIMIT',
        'This session has reached its voice-time limit. Start a new session to continue.',
        { status: 429, retryable: false },
      );
    }
    if (session.usage.turns >= this.config.security.maxTurns) {
      throw new AppError(
        'SESSION_LIMIT',
        'This session has reached its conversation limit. Start a new session to continue.',
        { status: 429, retryable: false },
      );
    }
  }

  recordRequest(session: SessionRecord): void {
    this.touch(session);
    session.usage.requests += 1;
    if (session.usage.requests > this.config.security.maxRequests) {
      throw new AppError(
        'SESSION_LIMIT',
        'This session has reached its request limit. Start a new session to continue.',
        { status: 429 },
      );
    }
  }

  recordAudio(session: SessionRecord, bytes: number): void {
    session.usage.audioBytes += Math.max(0, bytes);
    if (session.usage.audioBytes > this.config.security.maxAudioBytes) {
      throw new AppError('SESSION_LIMIT', 'Audio quota for this session is exhausted.', {
        status: 429,
      });
    }
  }

  recordTurn(session: SessionRecord): void {
    session.usage.turns += 1;
    if (session.usage.turns > this.config.security.maxTurns) {
      throw new AppError('SESSION_LIMIT', 'Conversation limit reached for this session.', {
        status: 429,
      });
    }
  }

  recordSeconds(session: SessionRecord, seconds: number): void {
    session.usage.seconds += Math.max(0, seconds);
  }

  updateSettings(session: SessionRecord, settings: SessionConfig): void {
    session.settings = settings;
  }

  get(sessionId: string): SessionRecord | undefined {
    return this.sessions.get(sessionId);
  }

  revoke(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) session.revoked = true;
  }

  private touch(session: SessionRecord): void {
    if (session.revoked || session.expiresAt <= Date.now()) {
      throw new AppError('SESSION_EXPIRED', 'Your session has expired. Reinitialise the uplink.', {
        status: 401,
        retryable: true,
      });
    }
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      if (session.expiresAt + 60_000 < now) this.sessions.delete(id);
    }
  }

  dispose(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    this.cleanupTimer = null;
    this.sessions.clear();
  }
}
