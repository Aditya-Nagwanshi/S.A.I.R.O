import type {
  PublicCapabilities,
  SessionBootstrap,
  SessionSettings,
} from '../types/protocol';

const RAW_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
const API_BASE = RAW_BASE.replace(/\/$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { status?: number; code?: string; retryable?: boolean } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status ?? 0;
    this.code = options.code ?? 'NETWORK_ERROR';
    this.retryable = options.retryable ?? true;
  }
}

function url(path: string): string {
  return `${API_BASE}${path}`;
}

interface ApiErrorBody {
  error?: { code?: string; message?: string; retryable?: boolean };
}

async function parseError(response: Response): Promise<ApiError> {
  let body: ApiErrorBody | null = null;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    body = null;
  }
  return new ApiError(
    body?.error?.message ??
      (response.status === 0
        ? 'The backend is unreachable.'
        : `The backend returned ${response.status}.`),
    {
      status: response.status,
      code: body?.error?.code ?? `HTTP_${response.status}`,
      retryable: body?.error?.retryable ?? (response.status >= 500 || response.status === 429),
    },
  );
}

async function fetchJson<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url(path), {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(
      'The S.A.I.R.O. backend is unreachable. Confirm the server is running and VITE_API_BASE_URL is correct.',
      { code: 'NETWORK_ERROR', retryable: true },
    );
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const accessCode = {
  get(): string | undefined {
    try {
      return sessionStorage.getItem('sairo.access.v1') ?? undefined;
    } catch {
      return undefined;
    }
  },
  set(value: string): void {
    try {
      sessionStorage.setItem('sairo.access.v1', value);
    } catch {
      /* preferences are non-essential */
    }
  },
  clear(): void {
    try {
      sessionStorage.removeItem('sairo.access.v1');
    } catch {
      /* noop */
    }
  },
};

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  uptimeSeconds: number;
  gemini: {
    configured: boolean;
    liveModel: string;
    textModel: string;
    ttsEnabled: boolean;
  };
  accessCodeRequired: boolean;
  time: string;
}

export interface GeminiHealthResponse {
  status: 'ok' | 'degraded';
  gemini: {
    configured: boolean;
    reachable: boolean;
    model: string;
    latencyMs: number | null;
    error?: string;
  };
}

export const api = {
  getApiBase(): string {
    return API_BASE;
  },

  getWebSocketUrl(token: string): string {
    const base = API_BASE || (typeof window !== 'undefined' ? window.location.origin : '');
    let parsed: URL;
    try {
      parsed = new URL(base);
    } catch {
      return `/ws/live?token=${encodeURIComponent(token)}`;
    }
    const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${parsed.host}/ws/live?token=${encodeURIComponent(token)}`;
  },

  async createSession(
    settings: SessionSettings,
    access?: string,
  ): Promise<SessionBootstrap> {
    const payload: Record<string, unknown> = { settings };
    const code = access ?? accessCode.get();
    if (code) payload.accessCode = code;
    const bootstrap = await fetchJson<SessionBootstrap>('/api/session', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (code) accessCode.set(code);
    return bootstrap;
  },

  async revokeSession(token: string): Promise<void> {
    try {
      await fetchJson<void>('/api/session', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      /* best-effort revocation */
    }
  },

  async health(): Promise<HealthResponse> {
    return fetchJson<HealthResponse>('/api/health', { method: 'GET' });
  },

  async geminiHealth(): Promise<GeminiHealthResponse> {
    return fetchJson<GeminiHealthResponse>('/api/health/gemini', { method: 'GET' });
  },

  async chatStream(options: {
    token: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    signal?: AbortSignal;
    onDelta: (text: string) => void;
  }): Promise<void> {
    let response: Response;
    try {
      response = await fetch(url('/api/chat'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${options.token}`,
        },
        body: JSON.stringify({ messages: options.messages }),
        signal: options.signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      throw new ApiError('The text channel is unreachable.', {
        code: 'NETWORK_ERROR',
        retryable: true,
      });
    }
    if (!response.ok) throw await parseError(response);
    if (!response.body) throw new ApiError('The text channel returned no stream.', { status: 502 });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          const dataLine = block
            .split('\n')
            .find((line) => line.startsWith('data:'));
          if (!dataLine) continue;
          const payload = dataLine.slice(5).trim();
          if (!payload) continue;
          let event: { type: string; text?: string; message?: string; code?: string; retryable?: boolean };
          try {
            event = JSON.parse(payload) as typeof event;
          } catch {
            continue;
          }
          if (event.type === 'delta' && event.text) options.onDelta(event.text);
          if (event.type === 'error') {
            throw new ApiError(event.message ?? 'The text channel failed.', {
              code: event.code ?? 'UPSTREAM_ERROR',
              retryable: event.retryable ?? true,
              status: 502,
            });
          }
          if (event.type === 'done') return;
        }
      }
    } finally {
      reader.releaseLock();
    }
  },

  async tts(options: {
    token: string;
    text: string;
    voice?: string;
    style?: string;
    signal?: AbortSignal;
  }): Promise<{ audioBase64: string; mimeType: string; voice: string }> {
    return fetchJson('/api/tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${options.token}` },
      signal: options.signal,
      body: JSON.stringify({ text: options.text, voice: options.voice, style: options.style }),
    });
  },

  async previewVoice(token: string, voice: string): Promise<{ audioBase64: string; mimeType: string }> {
    return fetchJson('/api/voices/preview', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ voice }),
    });
  },

  setAccessCode(code: string): void {
    accessCode.set(code);
  },

  hasAccessCode(): boolean {
    return Boolean(accessCode.get());
  },

  clearAccessCode(): void {
    accessCode.clear();
  },
};

export function capabilitiesSummary(capabilities: PublicCapabilities | null): string {
  return capabilities ? capabilities.liveModel.toUpperCase() : 'GEMINI LIVE';
}
