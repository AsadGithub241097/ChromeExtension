import type { Request, Response } from "express";
import { asyncHandler } from "../utils/async-handler.js";
import { StoredFileRepository } from "../repositories/index.js";
import { UploadService } from "../services/upload.service.js";
import type { IStorageAdapter } from "../services/storage/storage.types.js";
import { AppError } from "../utils/errors.js";

export function createFilesController(storage: IStorageAdapter) {
  const uploads = new UploadService(storage);
  const repo = new StoredFileRepository();

  return {
    upload: asyncHandler(async (req: Request, res: Response) => {
      if (!req.auth) throw new AppError("Unauthorized", 401);
      const file = req.file;
      if (!file) throw new AppError("No file uploaded", 400);
      const meta = await uploads.saveUploaded(req.auth.userId, file);
      res.status(201).json(meta);
    }),

    list: asyncHandler(async (req: Request, res: Response) => {
      if (!req.auth) throw new AppError("Unauthorized", 401);
      const items = await repo.listByUser(req.auth.userId);
      res.json({ items });
    }),
  };
}
