import { Router } from 'express';
import type { AppConfig } from '../config/env.js';
import type { GeminiService } from '../services/geminiService.js';
import type { SessionStore } from '../services/sessionService.js';
import { createHealthController, createVoicesController } from '../controllers/healthController.js';
import { createSessionController } from '../controllers/sessionController.js';
import { createChatController } from '../controllers/chatController.js';
import { createRateLimiters, requireSession } from '../middleware/security.js';

export function createApiRouter(deps: {
  config: AppConfig;
  gemini: GeminiService;
  store: SessionStore;
}): Router {
  const { config, gemini, store } = deps;
  const router = Router();
  const limits = createRateLimiters(config);
  const health = createHealthController(config, gemini);
  const voices = createVoicesController();
  const sessions = createSessionController(config, store);
  const chat = createChatController(gemini, store);

  router.use(limits.general);

  router.get('/health', health.health);
  router.get('/health/gemini', limits.probe, health.geminiHealth);
  router.get('/voices', voices.list);

  router.post('/session', limits.session, sessions.create);
  router.delete('/session', requireSession(store), sessions.revoke);

  router.post('/chat', limits.chat, requireSession(store), chat.stream);
  router.post('/tts', limits.tts, requireSession(store), chat.tts);
  router.post('/voices/preview', limits.tts, requireSession(store), chat.preview);

  return router;
}
