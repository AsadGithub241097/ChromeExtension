import { Router } from "express";
import type { IStorageAdapter } from "../services/storage/storage.types.js";
import { createPdfController } from "../controllers/pdf.controller.js";
import { requireAuth } from "../middlewares/auth.middleware.js";

/**
 * @swagger
 * /pdf/merge:
 *   post:
 *     summary: Merge PDFs into one download
 *     tags: [PDF]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fileIds]
 *             properties:
 *               fileIds:
 *                 type: array
 *                 items: { type: string }
 *               outputName: { type: string }
 */
/**
 * @swagger
 * /pdf/split:
 *   post:
 *     summary: Split PDF by page ranges (ZIP if multiple parts)
 *     tags: [PDF]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fileId, ranges]
 */

export function pdfRouter(storage: IStorageAdapter) {
  const r = Router();
  const c = createPdfController(storage);

  r.post("/merge", requireAuth, c.merge);
  r.post("/split", requireAuth, c.split);
  return r;
}
