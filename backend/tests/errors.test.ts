import { describe, expect, it } from 'vitest';
import { AppError, mapGeminiError } from '../src/utils/errors.js';

describe('mapGeminiError', () => {
  it('treats an aborted/timed-out provider call as a retryable outage', () => {
    const mapped = mapGeminiError(new Error('This operation was aborted'));
    expect(mapped.code).toBe('GEMINI_UNAVAILABLE');
    expect(mapped.retryable).toBe(true);
    expect(mapped.status).toBe(503);
  });

  it('passes through an existing AppError unchanged', () => {
    const original = new AppError('GEMINI_QUOTA', 'rate limited', { status: 429, retryable: true });
    expect(mapGeminiError(original)).toBe(original);
  });

  it('maps a missing model to a non-retryable configuration error', () => {
    const mapped = mapGeminiError({ status: 404, message: 'model not found' });
    expect(mapped.code).toBe('GEMINI_MODEL');
    expect(mapped.retryable).toBe(false);
  });

  it('maps provider overload to a retryable unavailable error', () => {
    const mapped = mapGeminiError({ status: 503, message: 'Service Unavailable' });
    expect(mapped.code).toBe('GEMINI_UNAVAILABLE');
    expect(mapped.retryable).toBe(true);
  });

  it('never exposes raw provider text in the client-facing message', () => {
    const mapped = mapGeminiError(
      new Error('{"error":{"code":503,"message":"internal key abc123"}}'),
    );
    expect(mapped.message).not.toContain('abc123');
    expect(mapped.message).not.toContain('{"error"');
  });
});
