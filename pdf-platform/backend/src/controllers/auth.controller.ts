import { z } from "zod";
import type { Request, Response } from "express";
import { AuthService } from "../services/auth.service.js";
import { asyncHandler } from "../utils/async-handler.js";
import { AppError } from "../utils/errors.js";

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export class AuthController {
  constructor(private readonly authService: AuthService = new AuthService()) {}

  register = asyncHandler(async (req: Request, res: Response) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.message, 400);
    const result = await this.authService.register(parsed.data.email, parsed.data.password, parsed.data.name);
    res.status(201).json(result);
  });

  login = asyncHandler(async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.message, 400);
    const result = await this.authService.login(parsed.data.email, parsed.data.password);
    res.json(result);
  });
}
