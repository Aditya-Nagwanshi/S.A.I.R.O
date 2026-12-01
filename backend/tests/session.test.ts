import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { SessionStore } from '../src/services/sessionService.js';
import { AppError } from '../src/utils/errors.js';

const config = loadConfig({
  NODE_ENV: 'test',
  SESSION_SECRET: 'x'.repeat(48),
  SESSION_TTL_SECONDS: '3600',
  SESSION_MAX_SECONDS: '60',
  SESSION_MAX_TURNS: '2',
  SESSION_MAX_REQUESTS: '2',
  SESSION_MAX_AUDIO_BYTES: '1000000',
  ENABLE_TTS: 'false',
  CORS_ORIGINS: 'http://localhost:5173',
});

let cleanup: SessionStore | null = null;
afterEach(() => {
  cleanup?.dispose();
  cleanup = null;
});

function makeStore(source = config): SessionStore {
  const store = new SessionStore(source);
  cleanup = store;
  return store;
}

describe('SessionStore', () => {
  it('issues and verifies a short-lived session capability', () => {
    const store = makeStore();
    const issued = store.create('127.0.0.1');
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(store.verify(issued.token).id).toBe(issued.session.id);
  });

  it('enforces the optional shared access code', () => {
    const gated = loadConfig({
      NODE_ENV: 'test',
      SESSION_SECRET: 'x'.repeat(48),
      ACCESS_CODE: 'open-sesame',
    });
    const store = makeStore(gated);
    expect(() => store.create('127.0.0.1')).toThrow(AppError);
    expect(() => store.create('127.0.0.1', undefined, 'wrong')).toThrow(/access code/i);
    expect(store.create('127.0.0.1', undefined, 'open-sesame').session.id).toMatch(/^ses_/);
  });

  it('tracks turns, requests and audio quotas', () => {
    const store = makeStore();
    const { session } = store.create('127.0.0.1');
    store.recordTurn(session);
    store.recordTurn(session);
    expect(() => store.recordTurn(session)).toThrow(/conversation limit/i);
    store.recordRequest(session);
    store.recordRequest(session);
    expect(() => store.recordRequest(session)).toThrow(/request limit/i);
    expect(() => store.recordAudio(session, 1_000_001)).toThrow(/audio quota/i);
  });

  it('enforces simultaneous connection limits', () => {
    const store = makeStore();
    const { session } = store.create('127.0.0.1');
    store.connect(session);
    store.connect(session);
    expect(() => store.connect(session)).toThrow(/simultaneous/i);
    store.disconnect(session);
    store.disconnect(session);
    expect(() => store.connect(session)).not.toThrow();
  });

  it('revokes sessions', () => {
    const store = makeStore();
    const issued = store.create('127.0.0.1');
    store.revoke(issued.session.id);
    expect(() => store.verify(issued.token)).toThrow(/expired/i);
  });

  it('fails closed in production without a long session secret', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        SESSION_SECRET: 'short',
        GEMINI_API_KEY: 'x',
        CORS_ORIGINS: 'https://sairo.example',
      }),
    ).toThrow(/at least 32/i);
  });
});
