import { LocalStorageAdapter } from "./local.adapter.js";
import type { IStorageAdapter } from "./storage.types.js";

export type StorageDriver = "local" | "s3";

export function createStorage(driver: StorageDriver = "local"): IStorageAdapter {
  if (driver === "local") return new LocalStorageAdapter();
  // Future: return new S3StorageAdapter() when env.AWS_* are set
  throw new Error(`Unknown storage driver: ${driver}`);
}
