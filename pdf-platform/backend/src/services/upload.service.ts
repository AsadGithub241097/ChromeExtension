import { v4 as uuid } from "uuid";
import type { Express } from "express";
import { env } from "../configs/env.js";
import { AppError } from "../utils/errors.js";
import type { IStorageAdapter } from "./storage/storage.types.js";
import { StoredFileRepository } from "../repositories/index.js";

export class UploadService {
  constructor(
    private readonly storage: IStorageAdapter,
    private readonly files = new StoredFileRepository(),
  ) {}

  maxBytes() {
    return env.MAX_FILE_MB * 1024 * 1024;
  }

  async saveUploaded(userId: string, file: Express.Multer.File) {
    const max = this.maxBytes();
    if (file.size > max) throw new AppError(`File exceeds ${env.MAX_FILE_MB}MB limit`, 413);
    const ext = file.originalname.split(".").pop() || "bin";
    const storageKey = `${uuid()}.${ext}`;
    await this.storage.save(storageKey, file.buffer);
    const record = await this.files.create({
      userId,
      originalName: file.originalname,
      storageKey,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    });
    return {
      id: String(record._id),
      originalName: record.originalName,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      createdAt: record.createdAt,
    };
  }
}
