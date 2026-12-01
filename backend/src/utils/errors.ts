export type ErrorCode =
  | 'INVALID_REQUEST'
  | 'UNAUTHORIZED'
  | 'ACCESS_CODE_REQUIRED'
  | 'FORBIDDEN_ORIGIN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'SESSION_EXPIRED'
  | 'SESSION_LIMIT'
  | 'GEMINI_NOT_CONFIGURED'
  | 'GEMINI_AUTH'
  | 'GEMINI_QUOTA'
  | 'GEMINI_UNAVAILABLE'
  | 'GEMINI_MODEL'
  | 'GEMINI_INVALID_RESPONSE'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL';

export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly expose: boolean;

  constructor(
    code: ErrorCode,
    message: string,
    options: { status?: number; retryable?: boolean; expose?: boolean; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.status = options.status ?? 500;
    this.retryable = options.retryable ?? false;
    this.expose = options.expose ?? true;
  }
}

export const badRequest = (message = 'The request could not be understood.') =>
  new AppError('INVALID_REQUEST', message, { status: 400 });

export const unauthorized = (message = 'A valid session is required.') =>
  new AppError('UNAUTHORIZED', message, { status: 401 });

export const notFound = (message = 'Resource not found.') =>
  new AppError('NOT_FOUND', message, { status: 404 });

/**
 * Convert provider/SDK failures into safe, actionable client errors.
 * Raw provider messages stay in server logs only.
 */
export function mapGeminiError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const record = (error ?? {}) as Record<string, unknown>;
  const status = typeof record.status === 'number' ? record.status : Number(record.code);
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (status === 401 || status === 403 || lower.includes('api key') || lower.includes('permission')) {
    return new AppError(
      'GEMINI_AUTH',
      'The AI service credential was rejected. Check the server-side Gemini key.',
      { status: 502, retryable: false, cause: error },
    );
  }
  if (status === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource exhausted')) {
    return new AppError(
      'GEMINI_QUOTA',
      'The AI service is temporarily rate-limited. S.A.I.R.O. will be available again shortly.',
      { status: 429, retryable: true, cause: error },
    );
  }
  if (status === 404 || lower.includes('not found') || lower.includes('unsupported model')) {
    return new AppError(
      'GEMINI_MODEL',
      'The configured Gemini model is unavailable. Update GEMINI_LIVE_MODEL on the server.',
      { status: 502, retryable: false, cause: error },
    );
  }
  if (
    status === 503 ||
    status === 500 ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('aborted') ||
    lower.includes('timeout')
  ) {
    return new AppError(
      'GEMINI_UNAVAILABLE',
      'The AI service is temporarily unavailable. Reconnection will be attempted.',
      { status: 503, retryable: true, cause: error },
    );
  }
  if (lower.includes('invalid response') || lower.includes('invalid json') || lower.includes('parse')) {
    return new AppError(
      'GEMINI_INVALID_RESPONSE',
      'The AI service returned an unexpected response. Please retry.',
      { status: 502, retryable: true, cause: error },
    );
  }
  return new AppError('UPSTREAM_ERROR', 'The AI uplink failed. Please retry.', {
    status: 502,
    retryable: true,
    cause: error,
  });
}
