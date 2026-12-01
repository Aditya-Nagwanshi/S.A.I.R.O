import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { GeminiService } from '../src/services/geminiService.js';
import { SessionStore } from '../src/services/sessionService.js';
import type { SessionConfig } from '../src/types/protocol.js';

const TEST_KEY = 'super-secret-test-key-never-leak';

const config = loadConfig({
  NODE_ENV: 'test',
  GEMINI_API_KEY: TEST_KEY,
  SESSION_SECRET: 'test-session-secret-that-is-long-enough-1234567890',
  ENABLE_TTS: 'false',
  CORS_ORIGINS: 'http://localhost:5173',
  LOG_LEVEL: 'silent',
});

let store: SessionStore | null = null;
afterEach(() => {
  store?.dispose();
  store = null;
});

function buildApp(gemini: GeminiService) {
  store = new SessionStore(config);
  return { app: createApp({ config, gemini, store }), store };
}

async function issue(storeRef: SessionStore): Promise<string> {
  return storeRef.create('127.0.0.1').token;
}

describe('HTTP API', () => {
  it('reports health without leaking credentials', async () => {
    const gemini = new GeminiService(config);
    const { app } = buildApp(gemini);
    const response = await request(app).get('/api/health').expect(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.gemini.configured).toBe(true);
    expect(JSON.stringify(response.body)).not.toContain(TEST_KEY);
    expect(JSON.stringify(response.body)).not.toContain(config.security.sessionSecret);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('creates a capability session and never returns the API key', async () => {
    const gemini = new GeminiService(config);
    const { app } = buildApp(gemini);
    const response = await request(app)
      .post('/api/session')
      .send({
        settings: {
          voice: 'Charon',
          persona: 'strategist',
          language: 'auto',
          responseStyle: 'balanced',
          memory: ['Likes concise answers'],
        },
      })
      .expect(201);

    expect(response.body.token).toBeTypeOf('string');
    expect(response.body.sessionId).toMatch(/^ses_/);
    expect(response.body.capabilities.voices.length).toBeGreaterThanOrEqual(8);
    expect(response.body.capabilities.limits.maxTurns).toBe(60);
    const raw = JSON.stringify(response.body);
    expect(raw).not.toContain(TEST_KEY);
    expect(raw).not.toContain('super-secret');
    expect(raw).not.toContain('SESSION_SECRET');
  });

  it('validates session settings', async () => {
    const gemini = new GeminiService(config);
    const { app } = buildApp(gemini);
    const badVoice = await request(app)
      .post('/api/session')
      .send({ settings: { voice: 'NotARealVoice' } })
      .expect(400);
    expect(badVoice.body.error.code).toBe('INVALID_REQUEST');
    expect(badVoice.body.error.message).toMatch(/voice/i);

    const tooMuchMemory = await request(app)
      .post('/api/session')
      .send({
        settings: {
          memory: Array.from({ length: 13 }, (_, index) => `memory ${index}`),
        },
      })
      .expect(400);
    expect(tooMuchMemory.body.error.code).toBe('INVALID_REQUEST');
  });

  it('rejects unauthorised access and disallowed origins', async () => {
    const gemini = new GeminiService(config);
    const { app } = buildApp(gemini);
    await request(app).post('/api/chat').send({ messages: [] }).expect(401);
    await request(app).get('/api/health').set('Origin', 'https://evil.example').expect(403);
    await request(app).get('/api/health').set('Origin', 'http://localhost:5173').expect(200);
  });

  it('streams typed chat replies as server-sent events', async () => {
    const settings: SessionConfig = {
      voice: 'Charon',
      persona: 'strategist',
      language: 'auto',
      responseStyle: 'balanced',
      memory: [],
    };
    const fake = {
      isConfigured: () => true,
      getStatus: async () => ({ configured: true, reachable: true, model: 'test', latencyMs: 1 }),
      async *streamText() {
        yield 'Consider ';
        yield 'the second order ';
        yield 'effects.';
      },
      synthesise: async () => ({ audioBase64: '', mimeType: 'audio/wav' }),
      connectLive: async () => {
        throw new Error('not used');
      },
      settings,
    } as unknown as GeminiService;

    const { app, store: localStore } = buildApp(fake);
    const token = await issue(localStore);
    const response = await request(app)
      .post('/api/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ messages: [{ role: 'user', content: 'Should we ship today?' }] })
      .expect(200)
      .expect('Content-Type', /text\/event-stream/);

    expect(response.text).toContain('"type":"delta","text":"Consider "');
    expect(response.text).toContain('"type":"done"');
  });

  it('fails TTS safely when disabled', async () => {
    const gemini = new GeminiService(config);
    const { app, store: localStore } = buildApp(gemini);
    const token = await issue(localStore);
    const response = await request(app)
      .post('/api/tts')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Status report.', voice: 'Charon' })
      .expect(403);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });

  it('returns structured 404 and JSON errors', async () => {
    const gemini = new GeminiService(config);
    const { app } = buildApp(gemini);
    const missing = await request(app).get('/api/does-not-exist').expect(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
    expect(missing.body.error.requestId).toBeTypeOf('string');

    const malformed = await request(app)
      .post('/api/session')
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400);
    expect(malformed.body.error.code).toBe('INVALID_REQUEST');
  });

  it('exposes the curated voice catalogue', async () => {
    const gemini = new GeminiService(config);
    const { app } = buildApp(gemini);
    const response = await request(app).get('/api/voices').expect(200);
    expect(response.body.voices.map((voice: { id: string }) => voice.id)).toContain('Charon');
    expect(response.body.defaultVoice).toBe('Charon');
    expect(JSON.stringify(response.body)).not.toContain(TEST_KEY);
  });
});
