import express, { type Express } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config/env.js';
import type { GeminiService } from './services/geminiService.js';
import type { SessionStore } from './services/sessionService.js';
import { createApiRouter } from './routes/api.js';
import {
  corsMiddleware,
  requestContext,
  securityHeaders,
} from './middleware/security.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { logger } from './utils/logger.js';

export interface AppDependencies {
  config: AppConfig;
  gemini: GeminiService;
  store: SessionStore;
}

export function createApp(deps: AppDependencies): Express {
  const { config } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('etag', false);

  app.use(requestContext());
  app.use(securityHeaders(config));
  app.use(corsMiddleware(config));
  app.use(express.json({ limit: '32kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use('/api', createApiRouter(deps));

  if (config.serveFrontend) {
    const indexFile = path.join(config.frontendDist, 'index.html');
    if (existsSync(indexFile)) {
      app.use(
        express.static(config.frontendDist, {
          index: false,
          maxAge: '1y',
          immutable: true,
          setHeaders(res, filePath) {
            if (filePath.endsWith('.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
            if (filePath.endsWith('.webmanifest') || filePath.endsWith('.json')) {
              res.setHeader('Cache-Control', 'public, max-age=3600');
            }
          },
        }),
      );
      app.use((req, res, next) => {
        if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/ws')) {
          res.setHeader('Cache-Control', 'no-cache');
          res.sendFile(indexFile);
          return;
        }
        next();
      });
      logger.info('Serving built frontend', { directory: config.frontendDist });
    } else {
      logger.warn('SERVE_FRONTEND is enabled but no production build was found', {
        directory: config.frontendDist,
        hint: 'Run `npm run build -w frontend` first.',
      });
    }
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
