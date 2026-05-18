import archiver from "archiver";
import { z } from "zod";
import type { Request, Response } from "express";
import { PdfToolkitService } from "../services/pdf/pdf-toolkit.service.js";
import { asyncHandler } from "../utils/async-handler.js";
import { AppError } from "../utils/errors.js";
import type { IStorageAdapter } from "../services/storage/storage.types.js";

const mergeSchema = z.object({
  fileIds: z
    .array(z.string().min(1))
    .min(2)
    .refine((ids) => new Set(ids).size === ids.length, { message: "fileIds must be unique" }),
  outputName: z.string().optional(),
});

const splitSchema = z.object({
  fileId: z.string().min(1),
  ranges: z
    .array(z.object({ start: z.number().int().positive(), end: z.number().int().positive() }))
    .min(1),
  baseName: z.string().optional(),
});

export function createPdfController(storage: IStorageAdapter) {
  const pdf = new PdfToolkitService(storage);

  return {
    merge: asyncHandler(async (req: Request, res: Response) => {
      if (!req.auth) throw new AppError("Unauthorized", 401);
      const parsed = mergeSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError(parsed.error.message, 400);
      const { buffer: pdfBuffer, filename } = await pdf.merge(
        req.auth.userId,
        parsed.data.fileIds,
        parsed.data.outputName,
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
      res.send(pdfBuffer);
    }),

    split: asyncHandler(async (req: Request, res: Response) => {
      if (!req.auth) throw new AppError("Unauthorized", 401);
      const parsed = splitSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError(parsed.error.message, 400);
      const parts = await pdf.splitByRanges(
        req.auth.userId,
        parsed.data.fileId,
        parsed.data.ranges,
        parsed.data.baseName ?? "split",
      );

      if (parts.length === 1) {
        const one = parts[0];
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(one.filename)}"`);
        res.send(one.buffer);
        return;
      }

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="split-parts.zip"');

      const archive = archiver("zip", { zlib: { level: 9 } });
      await new Promise<void>((resolve, reject) => {
        archive.on("error", reject);
        archive.on("end", resolve);
        archive.pipe(res);
        for (const p of parts) archive.append(p.buffer, { name: p.filename });
        void archive.finalize();
      });
    }),
  };
}
