import type { LiveServerEvent, SessionBootstrap } from '../types/protocol';
import type { ConnectionState } from '../types';
import { ApiError, api } from './api';

const RECONNECT_DELAYS = [600, 1400, 2800, 5000, 8000];
const PING_INTERVAL_MS = 10_000;
const PONG_TIMEOUT_MS = 26_000;

export interface LiveClientHandlers {
  onEvent: (event: LiveServerEvent) => void;
  onAudio: (data: ArrayBuffer) => void;
  onStatus: (status: ConnectionState) => void;
  onLatency: (ms: number) => void;
  onFatal: (message: string, code: string) => void;
}

interface LiveClientOptions {
  tokenProvider: (forceNew?: boolean) => Promise<SessionBootstrap>;
  handlers: LiveClientHandlers;
  WebSocketImpl?: typeof WebSocket;
}

/**
 * Browser transport for the Gemini Live relay. Owns reconnection, app-level
 * heartbeat/latency, and audio uplink. It never sees the Gemini API key.
 */
export class LiveClient {
  private socket: WebSocket | null = null;
  private manualClose = false;
  private fatal = false;
  private connecting = false;
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pongDeadline = 0;
  private lastPing = 0;
  private tokens: SessionBootstrap | null = null;
  private status: ConnectionState = 'offline';

  constructor(private readonly options: LiveClientOptions) {}

  async connect(): Promise<void> {
    if (this.connecting || this.socket) return;
    this.manualClose = false;
    this.fatal = false;
    this.connecting = true;
    this.setStatus('connecting');
    try {
      const bootstrap = await this.bootstrapToken(false);
      this.open(bootstrap.token);
    } catch (error) {
      this.connecting = false;
      this.setStatus('error');
      throw error;
    }
  }

  private async bootstrapToken(forceNew: boolean): Promise<SessionBootstrap> {
    if (!forceNew && this.tokens && this.tokens.expiresAt - Date.now() > 90_000) {
      return this.tokens;
    }
    const bootstrap = await this.options.tokenProvider(forceNew);
    this.tokens = bootstrap;
    return bootstrap;
  }

  private open(token: string): void {
    const Socket = this.options.WebSocketImpl ?? WebSocket;
    const socket = new Socket(api.getWebSocketUrl(token));
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    this.connecting = false;

    socket.onopen = () => {
      this.attempt = 0;
      this.lastPing = performance.now();
      this.pongDeadline = performance.now() + PONG_TIMEOUT_MS;
      this.startPing();
    };

    socket.onmessage = (message: MessageEvent) => {
      if (typeof message.data === 'string') {
        let event: LiveServerEvent;
        try {
          event = JSON.parse(message.data) as LiveServerEvent;
        } catch {
          return;
        }
        if (event.type === 'ready') {
          this.attempt = 0;
          this.setStatus('online');
        }
        if (event.type === 'pong') {
          this.options.handlers.onLatency(Math.max(0, Math.round(performance.now() - event.t)));
          return;
        }
        if (event.type === 'error' && event.fatal) {
          this.fatal = true;
          this.options.handlers.onFatal(event.message, event.code);
        }
        this.options.handlers.onEvent(event);
        return;
      }
      this.pongDeadline = performance.now() + PONG_TIMEOUT_MS;
      if (message.data instanceof ArrayBuffer) {
        this.options.handlers.onAudio(message.data);
      }
    };

    socket.onerror = () => {
      /* close handler drives recovery */
    };

    socket.onclose = (event: CloseEvent) => {
      this.stopPing();
      if (this.socket === socket) this.socket = null;
      if (this.manualClose || this.fatal) {
        this.setStatus(this.fatal ? 'error' : 'offline');
        return;
      }
      if (event.code === 4008) {
        this.fatal = true;
        this.setStatus('error');
        this.options.handlers.onFatal(
          'This session has reached its usage limit. Start a new session to continue.',
          'SESSION_LIMIT',
        );
        return;
      }
      if (event.code === 4009) {
        this.fatal = true;
        this.setStatus('error');
        this.options.handlers.onFatal('The relay rejected this client for excessive traffic.', 'RATE_LIMITED');
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.manualClose || this.fatal || this.reconnectTimer !== null) return;
    if (this.attempt >= RECONNECT_DELAYS.length) {
      this.setStatus('error');
      this.options.handlers.onFatal(
        'The voice uplink could not be restored. Start a new session.',
        'RECONNECT_FAILED',
      );
      return;
    }
    const delay = RECONNECT_DELAYS[this.attempt] ?? 8000;
    this.attempt += 1;
    this.setStatus('reconnecting');
    this.options.handlers.onEvent({
      type: 'reconnecting',
      attempt: this.attempt,
      delayMs: delay,
      message: 'Restoring the secure voice uplink.',
    });
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.reconnect();
    }, delay);
  }

  private async reconnect(): Promise<void> {
    if (this.manualClose || this.fatal) return;
    try {
      const bootstrap = await this.bootstrapToken(this.attempt > 2);
      this.open(bootstrap.token);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.tokens = null;
        this.scheduleReconnect();
        return;
      }
      this.scheduleReconnect();
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
      if (performance.now() > this.pongDeadline) {
        this.options.handlers.onEvent({
          type: 'error',
          code: 'HEARTBEAT_TIMEOUT',
          message: 'The voice uplink stopped responding. Reconnecting.',
          retryable: true,
          fatal: false,
        });
        try {
          this.socket.close(4000, 'heartbeat timeout');
        } catch {
          /* noop */
        }
        return;
      }
      this.lastPing = performance.now();
      this.socket.send(JSON.stringify({ type: 'ping', t: this.lastPing }));
    }, PING_INTERVAL_MS);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private setStatus(status: ConnectionState): void {
    if (this.status === status) return;
    this.status = status;
    this.options.handlers.onStatus(status);
  }

  getStatus(): ConnectionState {
    return this.status;
  }

  sendAudio(data: ArrayBuffer): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    try {
      this.socket.send(data);
      return true;
    } catch {
      return false;
    }
  }

  sendText(text: string): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    try {
      this.socket.send(JSON.stringify({ type: 'text', text }));
      return true;
    } catch {
      return false;
    }
  }

  sendAudioStreamEnd(): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    try {
      this.socket.send(JSON.stringify({ type: 'audio_stream_end' }));
    } catch {
      /* noop */
    }
  }

  close(): void {
    this.manualClose = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'end' }));
        }
        socket.close(1000, 'client ended session');
      } catch {
        socket.close();
      }
    }
    this.setStatus('offline');
    const token = this.tokens?.token;
    this.tokens = null;
    if (token) void api.revokeSession(token);
  }
}
