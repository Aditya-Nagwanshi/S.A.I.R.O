import type { SessionRecord } from '../services/sessionService.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      sessionRecord?: SessionRecord;
    }
  }
}

export {};
