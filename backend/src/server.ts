import { createServer } from 'node:http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { GeminiService } from './services/geminiService.js';
import { SessionStore } from './services/sessionService.js';
import { attachLiveWebSocketServer } from './websocket/server.js';
import { logger } from './utils/logger.js';

const gemini = new GeminiService(env);
const store = new SessionStore(env);
const app = createApp({ config: env, gemini, store });
const server = createServer(app);
const websocket = attachLiveWebSocketServer(server, { gemini, store, config: env });

server.listen(env.port, env.host, () => {
  logger.info('S.A.I.R.O. backend online', {
    host: env.host,
    port: env.port,
    environment: env.nodeEnv,
    liveModel: env.gemini.liveModel,
    geminiConfigured: gemini.isConfigured(),
    accessCodeRequired: env.security.accessCodeRequired,
    frontendServed: env.serveFrontend,
  });
  if (!gemini.isConfigured()) {
    logger.warn('GEMINI_API_KEY is not configured. The interface will run, but voice will be offline.');
  }
  if (env.isProduction && !env.security.accessCodeRequired) {
    logger.warn(
      'PUBLIC DEPLOYMENT WARNING: ACCESS_CODE is not set. Session creation is rate-limited, but a shared access code is strongly recommended.',
    );
  }
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutting down', { signal, activeSockets: websocket.connectionCount() });
  const force = setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);
  force.unref();
  try {
    await websocket.close();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    store.dispose();
    clearTimeout(force);
    process.exit(0);
  } catch (error) {
    logger.error('Graceful shutdown failed', {
      detail: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', {
    detail: reason instanceof Error ? reason.message : String(reason),
  });
});
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', { detail: error.message, stack: error.stack });
});
