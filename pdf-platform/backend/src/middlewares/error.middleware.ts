import type { ErrorRequestHandler } from "express";
import { AppError } from "../utils/errors.js";

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: { message: err.message, code: err.code ?? null },
    });
  }
  console.error(err);
  return res.status(500).json({ error: { message: "Internal server error", code: "INTERNAL" } });
};
