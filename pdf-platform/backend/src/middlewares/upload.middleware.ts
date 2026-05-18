import multer from "multer";
import { env } from "../configs/env.js";

const storage = multer.memoryStorage();

export const uploadMiddleware = multer({
  storage,
  limits: { fileSize: env.MAX_FILE_MB * 1024 * 1024 },
});
