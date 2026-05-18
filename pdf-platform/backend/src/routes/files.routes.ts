import { Router } from "express";
import type { IStorageAdapter } from "../services/storage/storage.types.js";
import { createFilesController } from "../controllers/files.controller.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { uploadMiddleware } from "../middlewares/upload.middleware.js";

/**
 * @swagger
 * /files/upload:
 *   post:
 *     summary: Upload a file (multipart)
 *     tags: [Files]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 */
/**
 * @swagger
 * /files:
 *   get:
 *     summary: List recent uploads
 *     tags: [Files]
 *     security: [{ bearerAuth: [] }]
 */

export function filesRouter(storage: IStorageAdapter) {
  const r = Router();
  const c = createFilesController(storage);

  r.post("/upload", requireAuth, uploadMiddleware.single("file"), c.upload);
  r.get("/", requireAuth, c.list);
  return r;
}
