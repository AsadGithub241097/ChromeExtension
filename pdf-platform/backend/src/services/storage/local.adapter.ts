import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../../configs/env.js";
import type { IStorageAdapter } from "./storage.types.js";

/** Local disk storage; swap for S3Adapter without changing callers. */
export class LocalStorageAdapter implements IStorageAdapter {
  constructor(private readonly baseDir = env.UPLOAD_DIR) {}

  async ensureDir() {
    await fs.mkdir(this.baseDir, { recursive: true });
  }

  resolvePath(storageKey: string) {
    const safe = path.basename(storageKey);
    return path.join(this.baseDir, safe);
  }

  async save(storageKey: string, buffer: Buffer): Promise<void> {
    await this.ensureDir();
    await fs.writeFile(this.resolvePath(storageKey), buffer);
  }

  async read(storageKey: string): Promise<Buffer> {
    return fs.readFile(this.resolvePath(storageKey));
  }

  async delete(storageKey: string): Promise<void> {
    try {
      await fs.unlink(this.resolvePath(storageKey));
    } catch {
      /* ignore missing */
    }
  }
}

/** Placeholder for AWS S3 — implement upload/download/delete with SDK v3. */
export class S3StorageAdapter implements IStorageAdapter {
  async save(): Promise<void> {
    throw new Error("S3StorageAdapter not implemented; use LocalStorageAdapter or implement SDK calls.");
  }

  async read(): Promise<Buffer> {
    throw new Error("S3StorageAdapter not implemented");
  }

  async delete(): Promise<void> {
    throw new Error("S3StorageAdapter not implemented");
  }
}
