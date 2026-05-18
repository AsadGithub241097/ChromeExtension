import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const emptyToUndef = (v: unknown) => (v === "" ? undefined : v);

const schema = z.object({
  PORT: z.coerce.number().default(4000),
  MONGODB_URI: z.string(),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES: z.string().default("7d"),
  GOOGLE_CLIENT_ID: z.preprocess(emptyToUndef, z.string().optional()),
  GOOGLE_CLIENT_SECRET: z.preprocess(emptyToUndef, z.string().optional()),
  GOOGLE_CALLBACK_URL: z.preprocess(emptyToUndef, z.string().optional()),
  FRONTEND_ORIGIN: z.string().default("http://localhost:5173"),
  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_FILE_MB: z.coerce.number().default(50),
});

export const env = schema.parse(process.env);
