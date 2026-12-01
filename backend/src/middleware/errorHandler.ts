import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { formatValidationError } from '../validators/schemas.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Endpoint not found.',
      retryable: false,
      requestId: req.requestId,
    },
  });
}

export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (res.headersSent) {
    res.end();
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'INVALID_REQUEST',
        message: formatValidationError(error),
        retryable: false,
        requestId: req.requestId,
      },
    });
    return;
  }

  if (error instanceof AppError) {
    if (error.status >= 500) {
      logger.error('Request failed', {
        requestId: req.requestId,
        code: error.code,
        detail: error.cause instanceof Error ? error.cause.message : undefined,
      });
    }
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.expose ? error.message : 'Request failed.',
        retryable: error.retryable,
        requestId: req.requestId,
      },
    });
    return;
  }

  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({
      error: {
        code: 'INVALID_REQUEST',
        message: 'Malformed JSON body.',
        retryable: false,
        requestId: req.requestId,
      },
    });
    return;
  }

  logger.error('Unhandled error', {
    requestId: req.requestId,
    detail: error instanceof Error ? error.message : String(error),
  });
  res.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'The server encountered an unexpected condition.',
      retryable: true,
      requestId: req.requestId,
    },
  });
}
