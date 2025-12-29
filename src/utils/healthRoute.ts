import { Hono } from "hono";

type ReadyCheck = () => boolean | Promise<boolean>;
type ExtraInfo = Record<string, unknown> | (() => Record<string, unknown> | Promise<Record<string, unknown>>);

// --- App info (ENV > package.json > default) ---
let APP_NAME = Bun.env.APP_NAME ?? process.env.APP_NAME ?? "";
let APP_VERSION = Bun.env.APP_VERSION ?? process.env.APP_VERSION ?? "";
let APP_ENV = Bun.env.NODE_ENV ?? process.env.NODE_ENV ?? "development";

// Readiness state
let readyFlag = false;
let readyCheckFn: ReadyCheck | null = null;
let extraInfo: ExtraInfo = {};

// Allow server to override
export function setAppInfo(info: { name?: string; version?: string; env?: string } = {}) {
  if (info.name) APP_NAME = info.name;
  if (info.version) APP_VERSION = info.version;
  if (info.env) APP_ENV = info.env;
}

export function setReady(v: boolean) {
  readyFlag = v;
}

export function setReadyCheck(fn: ReadyCheck) {
  readyCheckFn = fn;
}

export function setExtraReadyInfo(info: ExtraInfo) {
  extraInfo = info;
}

/** Muat name & version dari package.json jika belum terisi oleh ENV */
export async function loadAppInfoFromPackage(pkgPath = "package.json") {
  try {
    const pkg = await Bun.file(pkgPath).json();
    if (!APP_NAME) APP_NAME = pkg?.name ?? "MyService";
    if (!APP_VERSION) APP_VERSION = pkg?.version ?? "Development";
  } catch {
    // fallback default jika gagal baca
    if (!APP_NAME) APP_NAME = "MyService";
    if (!APP_VERSION) APP_VERSION = "Development";
  }
}

export const healthRoutes = new Hono()
  .get("/healthz", (c) =>
    c.api.success(
      {
        ok: true,
        status: "ok",
        service: APP_NAME || "MyService",
        version: APP_VERSION || "Development",
        env: APP_ENV,
        time: new Date().toISOString(),
      },
      "Service is healthy",
      200
    )
  )
  .get("/readyz", async (c) => {
    const ok = readyCheckFn ? await readyCheckFn() : readyFlag;
    const extra = typeof extraInfo === "function" ? await (extraInfo as any)() : extraInfo;

    return c.api.success(
      {
        ok,
        service: APP_NAME || "MyService",
        version: APP_VERSION || "Development",
        env: APP_ENV,
        time: new Date().toISOString(),
        ...(extra || {}),
      },
      ok ? "Service is ready" : "Service is not ready",
      ok ? 200 : 503
    );
  })
  .get("/__info", (c) =>
    c.api.success(
      {
        name: APP_NAME || "MyService",
        version: APP_VERSION || "Development",
        env: APP_ENV,
        now: new Date().toISOString(),
        pid: process.pid,
        bun: { version: Bun.version, runtime: "bun" },
      },
      "Service info",
      200
    )
  );