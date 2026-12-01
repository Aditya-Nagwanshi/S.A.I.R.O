import type { Request, Response } from 'express';
import type { AppConfig } from '../config/env.js';
import type { SessionStore } from '../services/sessionService.js';
import { buildCapabilities } from './healthController.js';
import { CreateSessionSchema } from '../validators/schemas.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createSessionController(config: AppConfig, store: SessionStore) {
  return {
    create: asyncHandler(async (req: Request, res: Response) => {
      const input = CreateSessionSchema.parse(req.body ?? {});
      const issued = store.create(req.ip ?? 'unknown', input.settings, input.accessCode);
      res.status(201).json({
        token: issued.token,
        expiresAt: issued.expiresAt,
        sessionId: issued.session.id,
        capabilities: buildCapabilities(config),
      });
    }),

    revoke(req: Request, res: Response): void {
      if (req.sessionRecord) store.revoke(req.sessionRecord.id);
      res.status(204).end();
    },
  };
}
