import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { GeminiService } from '../src/services/geminiService.js';
import { SessionStore } from '../src/services/sessionService.js';

const config = loadConfig({
  NODE_ENV: 'test',
  GEMINI_API_KEY: 'test-key',
  SESSION_SECRET: 'test-session-secret-that-is-long-enough-1234567890',
  SERVE_FRONTEND: 'true',
  ENABLE_TTS: 'false',
  LOG_LEVEL: 'silent',
});

describe('production security headers', () => {
  it('keeps the CSP tight enough to allow the same-origin audio worklet', async () => {
    const gemini = new GeminiService(config);
    const store = new SessionStore(config);
    const app = createApp({ config, gemini, store });

    const response = await request(app).get('/api/health').expect(200);
    const csp = String(response.headers['content-security-policy'] ?? '');
    store.dispose();

    expect(csp).toContain("script-src 'self'");
    // AudioWorklet modules are evaluated against script-src. Allowing blob:
    // scripts here would only be needed by the old createObjectURL() worklet
    // path, which silently failed in the browser on the deployed build.
    expect(csp).not.toMatch(/script-src[^;]*blob:/);
    expect(csp).toContain("worker-src 'self'");
  });

  it('ships both audio processors from a static same-origin file', () => {
    const worklet = readFileSync(
      new URL('../../frontend/public/worklets/sairo-audio.js', import.meta.url),
      'utf8',
    );
    expect(worklet).toContain("registerProcessor('sairo-player'");
    expect(worklet).toContain("registerProcessor('sairo-capture'");
  });

  it('never loads worklets from a blob URL', () => {
    const engine = readFileSync(
      new URL('../../frontend/src/services/audioEngine.ts', import.meta.url),
      'utf8',
    );
    expect(engine).not.toContain('audioWorklet.addModule(workletUrl(PLAYER');
    expect(engine).toMatch(/worklets\/sairo-audio\.js/);
  });
});
