import type { Request, Response } from 'express';
import type { SessionStore } from '../services/sessionService.js';
import type { GeminiService } from '../services/geminiService.js';
import { ChatRequestSchema, TtsRequestSchema, VoicePreviewSchema } from '../validators/schemas.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError, mapGeminiError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function createChatController(gemini: GeminiService, store: SessionStore) {
  return {
    stream: asyncHandler(async (req: Request, res: Response) => {
      const session = req.sessionRecord;
      if (!session) throw new AppError('UNAUTHORIZED', 'Session required.', { status: 401 });
      store.recordRequest(session);
      const input = ChatRequestSchema.parse(req.body ?? {});
      if (input.messages.at(-1)?.role !== 'user') {
        throw new AppError('INVALID_REQUEST', 'The final message must be from the user.', {
          status: 400,
        });
      }

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let aborted = false;
      const heartbeat = setInterval(() => {
        if (!res.writableEnded) res.write(': keep-alive\n\n');
      }, 15_000);
      heartbeat.unref?.();
      res.on('close', () => {
        // IncomingMessage's `close` event also fires after a normal request
        // body has been consumed. Track the response instead so a completed
        // POST does not cancel its own streamed reply.
        if (!res.writableEnded) aborted = true;
        clearInterval(heartbeat);
      });

      const send = (payload: unknown) => {
        if (!aborted && !res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };

      try {
        for await (const delta of gemini.streamText(session.settings, input)) {
          if (aborted) break;
          send({ type: 'delta', text: delta });
        }
        send({ type: 'done' });
      } catch (error) {
        const mapped = mapGeminiError(error);
        logger.warn('Text chat stream ended with error', { code: mapped.code });
        send({
          type: 'error',
          code: mapped.code,
          message: mapped.message,
          retryable: mapped.retryable,
        });
      } finally {
        clearInterval(heartbeat);
        if (!res.writableEnded) res.end();
      }
    }),

    tts: asyncHandler(async (req: Request, res: Response) => {
      const session = req.sessionRecord;
      if (!session) throw new AppError('UNAUTHORIZED', 'Session required.', { status: 401 });
      const input = TtsRequestSchema.parse(req.body ?? {});
      store.recordRequest(session);
      const result = await gemini.synthesise(
        input.text,
        input.voice ?? session.settings.voice,
        input.style,
      );
      res.json({ ...result, voice: input.voice ?? session.settings.voice });
    }),

    preview: asyncHandler(async (req: Request, res: Response) => {
      const session = req.sessionRecord;
      if (!session) throw new AppError('UNAUTHORIZED', 'Session required.', { status: 401 });
      const input = VoicePreviewSchema.parse(req.body ?? {});
      store.recordRequest(session);
      const line = `Voice channel ${input.voice} calibrated. Systems remain under my control.`;
      const result = await gemini.synthesise(line, input.voice, 'calm, deep, confident');
      res.json({ ...result, voice: input.voice, preview: true });
    }),
  };
}
