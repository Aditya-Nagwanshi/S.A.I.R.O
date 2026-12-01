import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import type { LiveServerMessage, Session } from '@google/genai';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import type { GeminiService, LiveCallbacks } from '../src/services/geminiService.js';
import { SessionStore } from '../src/services/sessionService.js';
import { attachLiveWebSocketServer } from '../src/websocket/server.js';

const config = loadConfig({
  NODE_ENV: 'test',
  GEMINI_API_KEY: 'ws-test-key',
  SESSION_SECRET: 'ws-test-session-secret-that-is-long-enough',
  ENABLE_TTS: 'false',
  CORS_ORIGINS: 'http://localhost:5173',
  LOG_LEVEL: 'silent',
  SESSION_MAX_AUDIO_BYTES: '10000000',
});

interface Harness {
  server: Server;
  port: number;
  token: string;
  store: SessionStore;
  callbacks: () => LiveCallbacks | null;
  upstream: () => { sent: unknown[]; closed: boolean } | null;
  close: () => Promise<void>;
}

let harness: Harness | null = null;
const clients: WebSocket[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.terminate();
  if (harness) {
    await harness.close();
    harness = null;
  }
});

async function startHarness(): Promise<Harness> {
  const store = new SessionStore(config);
  let callbacks: LiveCallbacks | null = null;
  let upstreamState: { sent: unknown[]; closed: boolean } | null = null;

  const fakeGemini = {
    isConfigured: () => true,
    getStatus: async () => ({ configured: true, reachable: true, model: 'test', latencyMs: 1 }),
    async connectLive(_settings: unknown, cb: LiveCallbacks): Promise<Session> {
      callbacks = cb;
      upstreamState = { sent: [], closed: false };
      return {
        sendRealtimeInput: (payload: unknown) => upstreamState?.sent.push(payload),
        sendClientContent: () => undefined,
        close: () => {
          if (upstreamState) upstreamState.closed = true;
        },
      } as unknown as Session;
    },
    async *streamText() {
      yield 'unused';
    },
    synthesise: async () => ({ audioBase64: '', mimeType: 'audio/wav' }),
  } as unknown as GeminiService;

  const app = createApp({ config, gemini: fakeGemini, store });
  const server = createServer(app);
  const wsServer = attachLiveWebSocketServer(server, {
    gemini: fakeGemini,
    store,
    config,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no address');
  const token = store.create('127.0.0.1').token;

  return {
    server,
    port: address.port,
    token,
    store,
    callbacks: () => callbacks,
    upstream: () => upstreamState,
    close: async () => {
      await wsServer.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.dispose();
    },
  };
}

type Event = Record<string, unknown> & { type: string };

function connectClient(url: string, origin?: string): WebSocket {
  const client = new WebSocket(url, origin ? { origin } : undefined);
  client.on('error', () => {
    /* Expected for rejected upgrades; surfaced via unexpected-response. */
  });
  clients.push(client);
  return client;
}

function eventStream(client: WebSocket) {
  const events: Event[] = [];
  const binaries: Buffer[] = [];
  const waiters: Array<{ predicate: (event: Event) => boolean; resolve: (event: Event) => void }> = [];

  client.on('message', (data, isBinary) => {
    if (isBinary) {
      binaries.push(Buffer.from(data as Buffer));
      return;
    }
    const event = JSON.parse(Buffer.from(data as Buffer).toString('utf8')) as Event;
    events.push(event);
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index].predicate(event)) {
        waiters[index].resolve(event);
        waiters.splice(index, 1);
      }
    }
  });

  return {
    events,
    binaries,
    waitFor(predicate: (event: Event) => boolean, timeoutMs = 4000): Promise<Event> {
      const existing = events.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket event')), timeoutMs);
        waiters.push({
          predicate,
          resolve: (event) => {
            clearTimeout(timer);
            resolve(event);
          },
        });
      });
    },
  };
}

describe('Live WebSocket relay', () => {
  it('authenticates, relays transcripts, audio, typed input and interruption', async () => {
    const h = await startHarness();
    harness = h;
    const client = connectClient(`ws://127.0.0.1:${h.port}/ws/live?token=${h.token}`, 'http://localhost:5173');
    await once(client, 'open');
    const stream = eventStream(client);

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(h.callbacks()).not.toBeNull();
    h.callbacks()!.onmessage({ setupComplete: {} } as LiveServerMessage);

    const ready = await stream.waitFor((event) => event.type === 'ready');
    expect(ready).toMatchObject({
      sessionId: expect.stringMatching(/^ses_/),
      inputSampleRate: 16000,
      outputSampleRate: 24000,
      voice: 'Charon',
    });

    h.callbacks()!.onmessage({
      serverContent: { inputTranscription: { text: 'Sairo, status report.' } },
    } as LiveServerMessage);
    const userTranscript = await stream.waitFor(
      (event) => event.type === 'transcript' && event.role === 'user',
    );
    expect(userTranscript.text).toBe('Sairo, status report.');
    expect(userTranscript.final).toBe(false);

    h.callbacks()!.onmessage({
      serverContent: { outputTranscription: { text: 'All systems' } },
    } as LiveServerMessage);
    h.callbacks()!.onmessage({
      serverContent: { outputTranscription: { text: ' nominal.' } },
    } as LiveServerMessage);
    const modelTranscript = await stream.waitFor(
      (event) =>
        event.type === 'transcript' &&
        event.role === 'model' &&
        event.text === 'All systems nominal.',
    );
    expect(modelTranscript.text).toBe('All systems nominal.');

    h.callbacks()!.onmessage({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { data: Buffer.from([1, 2, 3, 4]).toString('base64') } }] },
      },
    } as LiveServerMessage);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(stream.binaries.some((buffer) => buffer.equals(Buffer.from([1, 2, 3, 4])))).toBe(true);

    h.callbacks()!.onmessage({
      serverContent: { turnComplete: true },
    } as LiveServerMessage);
    const complete = await stream.waitFor((event) => event.type === 'turn_complete');
    expect(complete.reason).toBe('complete');
    expect(
      stream.events.some(
        (event) => event.type === 'transcript' && event.role === 'model' && event.final === true,
      ),
    ).toBe(true);

    client.send(JSON.stringify({ type: 'text', text: 'Run diagnostics.' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(
      h.upstream()?.sent.some(
        (payload) => (payload as { text?: string }).text === 'Run diagnostics.',
      ),
    ).toBe(true);

    h.callbacks()!.onmessage({ serverContent: { interrupted: true } } as LiveServerMessage);
    await stream.waitFor((event) => event.type === 'interrupted');

    client.close();
    await once(client, 'close');
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(h.upstream()?.closed).toBe(true);
  });

  it('rejects invalid session tokens before upgrade', async () => {
    harness = await startHarness();
    const client = connectClient(`ws://127.0.0.1:${harness.port}/ws/live?token=forged`);
    const [request, response] = (await once(client, 'unexpected-response')) as [
      unknown,
      { statusCode: number },
    ];
    expect(response.statusCode).toBe(401);
    expect(request).toBeDefined();
  });

  it('rejects disallowed browser origins', async () => {
    harness = await startHarness();
    const client = connectClient(
      `ws://127.0.0.1:${harness.port}/ws/live?token=${harness.token}`,
      'https://evil.example',
    );
    const [, response] = (await once(client, 'unexpected-response')) as [
      unknown,
      { statusCode: number },
    ];
    expect(response.statusCode).toBe(403);
  });

  it('rejects malformed client messages without terminating the session', async () => {
    harness = await startHarness();
    const client = connectClient(
      `ws://127.0.0.1:${harness.port}/ws/live?token=${harness.token}`,
      'http://localhost:5173',
    );
    await once(client, 'open');
    const stream = eventStream(client);
    await new Promise((resolve) => setTimeout(resolve, 80));
    harness.callbacks()!.onmessage({ setupComplete: {} } as LiveServerMessage);
    await stream.waitFor((event) => event.type === 'ready');
    client.send('{not json');
    const error = await stream.waitFor((event) => event.type === 'error');
    expect(error.code).toBe('INVALID_REQUEST');
    expect(error.fatal).toBe(false);
    client.close();
  });
});
