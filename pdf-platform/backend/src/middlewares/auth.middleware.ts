import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../configs/env.js";
import { AppError } from "../utils/errors.js";
import type { JwtPayload } from "../services/auth.service.js";

function bearerToken(authHeader?: string) {
  if (!authHeader?.startsWith("Bearer ")) return null;
  return authHeader.slice(7);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = bearerToken(req.headers.authorization);
    if (!token) throw new AppError("Unauthorized", 401);
    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    req.auth = { ...decoded, userId: decoded.sub };
    next();
  } catch {
    next(new AppError("Unauthorized", 401));
  }
}
