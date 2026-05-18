import fs from "node:fs/promises";
import cors from "cors";
import express from "express";
import passport from "passport";
import { connectDb } from "./configs/database.js";
import { env } from "./configs/env.js";
import { configurePassport } from "./configs/passport.js";
import { setupSwagger } from "./configs/swagger.js";
import { errorHandler } from "./middlewares/error.middleware.js";
import { createApiRouter } from "./routes/index.js";
import { createStorage } from "./services/storage/index.js";

async function main() {
  await connectDb();
  await fs.mkdir(env.UPLOAD_DIR, { recursive: true });

  const storage = createStorage("local");
  const app = express();

  app.use(
    cors({
      origin: env.FRONTEND_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: `${env.MAX_FILE_MB}mb` }));

  configurePassport();
  app.use(passport.initialize());

  setupSwagger(app);

  app.use("/api/v1", createApiRouter(storage));
  app.use(errorHandler);

  app.listen(env.PORT, () => {
    console.warn(`PDF Platform API http://localhost:${env.PORT}`);
    console.warn(`Swagger UI http://localhost:${env.PORT}/api/docs`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
