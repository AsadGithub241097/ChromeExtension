import { Router } from "express";
import passport from "passport";
import type { Profile } from "passport";
import { AuthController } from "../controllers/auth.controller.js";
import { env } from "../configs/env.js";
import { asyncHandler } from "../utils/async-handler.js";
import { AuthService } from "../services/auth.service.js";
import { requireAuth } from "../middlewares/auth.middleware.js";

const auth = new AuthService();
const controller = new AuthController(auth);

function googleEnabled() {
  return !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_CALLBACK_URL);
}

/**
 * @swagger
 * /auth/register:
 *   post:
 *     summary: Register with email and password
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string, format: email }
 *               password: { type: string, minLength: 8 }
 *               name: { type: string }
 *     responses:
 *       201:
 *         description: Created
 */
/**
 * @swagger
 * /auth/login:
 *   post:
 *     summary: Login with email and password
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string }
 *               password: { type: string }
 *     responses:
 *       200:
 *         description: OK
 */
/**
 * @swagger
 * /auth/google:
 *   get:
 *     summary: Start Google OAuth
 *     tags: [Auth]
 */
/**
 * @swagger
 * /auth/google/callback:
 *   get:
 *     summary: Google OAuth callback (redirects to frontend with token)
 *     tags: [Auth]
 */
/**
 * @swagger
 * /auth/me:
 *   get:
 *     summary: Current user (JWT)
 *     tags: [Auth]
 *     security: [{ bearerAuth: [] }]
 */
export const authRouter = Router();

authRouter.get("/me", requireAuth, (req, res) => {
  if (!req.auth) {
    res.status(401).json({ error: { message: "Unauthorized" } });
    return;
  }
  res.json({ sub: req.auth.userId, email: req.auth.email });
});

authRouter.post("/register", controller.register);
authRouter.post("/login", controller.login);

authRouter.get("/google", (req, res, next) => {
  if (!googleEnabled()) {
    res.status(501).json({ error: { message: "Google OAuth is not configured", code: "GOOGLE_DISABLED" } });
    return;
  }
  passport.authenticate("google", { scope: ["profile", "email"], session: false })(req, res, next);
});

authRouter.get(
  "/google/callback",
  (req, res, next) => {
    if (!googleEnabled()) {
      res.redirect(`${env.FRONTEND_ORIGIN}/login?error=google_disabled`);
      return;
    }
    next();
  },
  passport.authenticate("google", {
    session: false,
    failureRedirect: `${env.FRONTEND_ORIGIN}/login?error=google`,
  }),
  asyncHandler(async (req, res) => {
    const profile = req.user as Profile;
    if (!profile.id) {
      res.redirect(`${env.FRONTEND_ORIGIN}/login?error=google_profile`);
      return;
    }
    const token = await auth.upsertGoogleUser({
      id: profile.id,
      email: profile.emails?.[0]?.value,
      displayName: profile.displayName ?? undefined,
    });
    res.redirect(`${env.FRONTEND_ORIGIN}/auth/callback?token=${encodeURIComponent(token)}`);
  }),
);
