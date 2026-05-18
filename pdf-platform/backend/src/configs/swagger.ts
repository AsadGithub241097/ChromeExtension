import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Express } from "express";
import swaggerJsdoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const apisGlob = path.join(
  __dirname,
  "..",
  "routes",
  process.env.NODE_ENV === "production" ? "*.js" : "*.ts",
);

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "PDF Platform API",
      version: "0.1.0",
    },
    servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
  },
  apis: [apisGlob],
};

export function setupSwagger(app: Express) {
  const spec = swaggerJsdoc(options);
  app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(spec));
}
