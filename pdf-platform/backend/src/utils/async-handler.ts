import type { RequestHandler } from "express";

type AsyncHandler = (...args: Parameters<RequestHandler>) => Promise<unknown>;

export function asyncHandler(fn: AsyncHandler): RequestHandler {
  return (req, res, next) => {
    void Promise.resolve(fn(req, res, next)).catch(next);
  };
}
