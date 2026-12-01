import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Express 5 handles rejected promises, but this keeps intent explicit and typed. */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}
