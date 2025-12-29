import { serve } from "bun";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { checkConnection } from "@/config/database";
import { responseMiddleware } from "@/middleware/response";
import { healthRoutes, setAppInfo, setReady } from "@/utils/healthRoute";
import { userRoutes } from "./modules/user/user.route";
import { authRoutes } from "./modules/auth/auth.route";
import { financeRoutes } from "./modules/finance/finance.route";
import { s3Routes } from "./modules/s3.routes";
import { newsRoutes } from "./modules/news/news.route";
import { publicRoutes } from "./modules/public.routes";

async function main() {
  const pkg = await Bun.file("package.json").json();

  const PORT = Number(Bun.env.EXPORT_PORT ?? process.env.EXPORT_PORT ?? 3000);
  const NODE_ENV = Bun.env.NODE_ENV ?? process.env.NODE_ENV ?? "development";
  const APP_NAME = pkg.name ?? "174nd";
  const APP_VERSION = pkg.version ?? "Development";
  const BASE_PATH = process.env.BASE_PATH || "/";
  const allowedOrigins = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const allowCredentials = (process.env.CORS_ALLOW_CREDENTIALS ?? "true") === "true";
  setAppInfo({
    name: APP_NAME,
    version: APP_VERSION,
    env: NODE_ENV,
  });

  await checkConnection();

  const app = new Hono();
  app
    // .use("*", logger())
    .use(responseMiddleware)
    .notFound((c) => {
      return c.api.error("Route not found", 404);
    })
    .use(
      "*",
      cors({
        origin: allowedOrigins,
        credentials: allowCredentials,
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: ["Content-Type", "Authorization"],
        exposeHeaders: ["Set-Cookie"], // opsional; kadang dibutuhkan tooling tertentu
      })
    );

  app
    .basePath(BASE_PATH) // Set base path jika diperlukan
    .route("/check", healthRoutes)
    .route("/files", s3Routes)
    .route("/public", publicRoutes)
    .route("/", authRoutes)
    .route("/users", userRoutes)
    .route("/finances", financeRoutes)
    .route("/news", newsRoutes);

  serve({
    fetch: app.fetch,
    port: PORT,
  });
  setReady(true);
  // Banner startup yang informatif
  console.log("========================================");
  console.log(`🚀 ${APP_NAME} v${APP_VERSION} Started`);
  console.log(`🌐 Env       : ${NODE_ENV}`);
  console.log(`🔌 Port      : ${PORT}`);
  console.log(`🗄️ Database  : Connected`);
  console.log(`🧰 Runtime   : Bun ${Bun.version}`);
  console.log(`📍 Base Path : ${BASE_PATH}`);
  console.log(`💓 Health    : GET ${BASE_PATH}check/healthz`);
  console.log(`🧪 Ready     : GET ${BASE_PATH}check/readyz`);
  console.log(`ℹ️ Info      : GET ${BASE_PATH}check/__info`);
  console.log("========================================\n");
}

main();
