import { Router } from "express";
import type { IStorageAdapter } from "../services/storage/storage.types.js";
import { authRouter } from "./auth.routes.js";
import { filesRouter } from "./files.routes.js";
import { pdfRouter } from "./pdf.routes.js";

/**
 * @swagger
 * /health:
 *   get:
 *     summary: Health check
 *     tags: [Meta]
 */
export function createApiRouter(storage: IStorageAdapter) {
  const r = Router();

  r.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  r.use("/auth", authRouter);
  r.use("/files", filesRouter(storage));
  r.use("/pdf", pdfRouter(storage));

  return r;
}
