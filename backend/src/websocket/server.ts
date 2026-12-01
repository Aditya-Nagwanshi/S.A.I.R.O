import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import type { AppConfig } from '../config/env.js';
import { LiveRelay } from '../services/liveRelay.js';
import type { GeminiService } from '../services/geminiService.js';
import type { SessionStore } from '../services/sessionService.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { LiveClientMessageSchema } from '../validators/schemas.js';

const LIVE_PATH = '/ws/live';
const MAX_CONNECTIONS = 250;
const MESSAGE_WINDOW_MS = 10_000;
const MAX_MESSAGES_PER_WINDOW = 320;

interface WsContext {
  gemini: GeminiService;
  store: SessionStore;
  config: AppConfig;
}

function normaliseOrigin(origin: string): string {
  try {
    return new URL(origin).origin.toLowerCase();
  } catch {
    return origin.trim().replace(/\/$/, '').toLowerCase();
  }
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  const body = JSON.stringify({ error: message });
  socket.write(
    `HTTP/1.1 ${status} ${status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : 'Bad Request'}\r\n` +
      'Connection: close\r\n' +
      'Content-Type: application/json\r\n' +
      'Cache-Control: no-store\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  );
  socket.destroy();
}

export function attachLiveWebSocketServer(
  server: Server,
  context: WsContext,
): { close: () => Promise<void>; connectionCount: () => number } {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 128 * 1024,
    perMessageDeflate: false,
    clientTracking: true,
  });

  const alive = new WeakMap<WebSocket, boolean>();

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    } catch {
      rejectUpgrade(socket, 400, 'Malformed request.');
      return;
    }
    if (url.pathname !== LIVE_PATH) {
      rejectUpgrade(socket, 404, 'Not found.');
      return;
    }

    const origin = req.headers.origin;
    if (origin) {
      const allowed = context.config.security.corsOrigins.map(normaliseOrigin);
      if (allowed.length > 0 && !allowed.includes(normaliseOrigin(origin))) {
        rejectUpgrade(socket, 403, 'Origin not allowed.');
        return;
      }
    } else if (context.config.isProduction) {
      rejectUpgrade(socket, 403, 'Origin required.');
      return;
    }

    let record;
    try {
      record = context.store.verify(url.searchParams.get('token') ?? undefined);
    } catch {
      rejectUpgrade(socket, 401, 'Session expired or invalid.');
      return;
    }
    if (!context.gemini.isConfigured()) {
      rejectUpgrade(socket, 503, 'AI service is not configured.');
      return;
    }
    if (wss.clients.size >= MAX_CONNECTIONS) {
      rejectUpgrade(socket, 503, 'Server at capacity.');
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, record);
    });
  });

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage, record: import('../services/sessionService.js').SessionRecord) => {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));

    const relay = new LiveRelay(ws, record, context);
    let windowStart = Date.now();
    let messageCount = 0;

    ws.on('message', (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => {
      const now = Date.now();
      if (now - windowStart > MESSAGE_WINDOW_MS) {
        windowStart = now;
        messageCount = 0;
      }
      if (++messageCount > MAX_MESSAGES_PER_WINDOW) {
        ws.close(4009, 'Message rate limit exceeded.');
        return;
      }

      if (isBinary) {
        const buffer = Buffer.isBuffer(data)
          ? data
          : Array.isArray(data)
            ? Buffer.concat(data)
            : Buffer.from(data);
        relay.handleAudio(buffer);
        return;
      }

      let parsed: unknown;
      try {
        const text = Buffer.isBuffer(data) ? data.toString('utf8') : Buffer.from(data as ArrayBuffer).toString('utf8');
        if (text.length > 8_000) {
          ws.close(4009, 'Message too large.');
          return;
        }
        parsed = JSON.parse(text);
      } catch {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'INVALID_REQUEST',
            message: 'Malformed message.',
            retryable: false,
            fatal: false,
          }),
        );
        return;
      }

      const message = LiveClientMessageSchema.safeParse(parsed);
      if (!message.success) {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'INVALID_REQUEST',
            message: 'Unsupported message payload.',
            retryable: false,
            fatal: false,
          }),
        );
        return;
      }

      const payload = message.data as import('../types/protocol.js').LiveClientMessage;
      switch (payload.type) {
        case 'text':
          relay.handleText(payload.text);
          break;
        case 'audio_stream_end':
          relay.handleAudioStreamEnd();
          break;
        case 'ping':
          relay.handlePing(payload.t);
          break;
        case 'end':
          relay.close();
          ws.close(1000, 'Session ended by client.');
          break;
      }
    });

    ws.on('close', () => relay.close());
    ws.on('error', (error) => {
      logger.debug('Client WebSocket error', { message: error.message });
      relay.close();
    });

    relay.start().catch((error: unknown) => {
      const appError =
        error instanceof AppError
          ? error
          : new AppError('INTERNAL', 'The live session could not start.', { status: 500 });
      logger.error('Unhandled relay start failure', { code: appError.code });
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: appError.code,
            message: appError.message,
            retryable: appError.retryable,
            fatal: true,
          }),
        );
        ws.close(1011, 'Session failed.');
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, 30_000);
  heartbeat.unref?.();

  return {
    close: async () => {
      clearInterval(heartbeat);
      for (const client of wss.clients) {
        try {
          client.close(1001, 'Server shutting down.');
        } catch {
          client.terminate();
        }
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
    connectionCount: () => wss.clients.size,
  };
}
