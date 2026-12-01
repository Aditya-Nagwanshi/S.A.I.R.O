import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../config/env.js';
import type { SessionStore } from '../services/sessionService.js';
import { AppError } from '../utils/errors.js';

export function requestContext(): RequestHandler {
  return (req, res, next) => {
    req.requestId = randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    res.setHeader('Cache-Control', 'no-store');
    next();
  };
}

export function securityHeaders(config: AppConfig): RequestHandler {
  return helmet({
    contentSecurityPolicy: config.serveFrontend
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
            imgSrc: ["'self'", 'data:', 'blob:'],
            mediaSrc: ["'self'", 'blob:'],
            connectSrc: ["'self'", 'ws:', 'wss:'],
            workerSrc: ["'self'", 'blob:'],
            frameAncestors: ["'none'"],
            baseUri: ["'self'"],
            formAction: ["'self'"],
          },
        }
      : false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'no-referrer' },
  });
}

export function corsMiddleware(config: AppConfig): RequestHandler {
  const allowed = config.security.corsOrigins.map((origin) => origin.replace(/\/$/, ''));
  return cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowed.includes(origin.replace(/\/$/, ''))) return callback(null, true);
      return callback(new AppError('FORBIDDEN_ORIGIN', 'Origin not allowed.', { status: 403 }));
    },
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    credentials: false,
    maxAge: 600,
  });
}

export function createRateLimiters(config: AppConfig) {
  const factor = config.isTest ? 20 : 1;
  const handler = (req: Request, res: Response) => {
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Slow the tempo and retry shortly.',
        retryable: true,
        requestId: req.requestId,
      },
    });
  };
  const base = {
    standardHeaders: 'draft-8' as const,
    legacyHeaders: false,
    handler,
  };
  return {
    general: rateLimit({ ...base, windowMs: 60_000, limit: 180 * factor }),
    session: rateLimit({ ...base, windowMs: 60_000, limit: 12 * factor }),
    chat: rateLimit({ ...base, windowMs: 60_000, limit: 30 * factor }),
    tts: rateLimit({ ...base, windowMs: 60_000, limit: 15 * factor }),
    probe: rateLimit({ ...base, windowMs: 60_000, limit: 12 * factor }),
  };
}

export function requireSession(store: SessionStore): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      next(new AppError('UNAUTHORIZED', 'A valid session is required.', { status: 401 }));
      return;
    }
    try {
      const record = store.verify(header.slice('Bearer '.length).trim());
      req.sessionRecord = record;
      next();
    } catch (error) {
      next(error);
    }
  };
}
