// src/middleware/auth.ts
import type { MiddlewareHandler } from "hono";
import { sign, verify } from "hono/jwt";
import { z } from "zod";
import { ACCESS_TOKEN_SECRET, REFRESH_TOKEN_SECRET, ACCESS_TOKEN_TTL, REFRESH_TOKEN_TTL, AUTH_COOKIES } from "@/config/auth";
import { getAccessTokenFromCookie, getRefreshTokenFromCookie } from "@/utils/auth-cookies";

const jwtPayloadBaseSchema = z.object({
  userId: z.number().int().positive(),
  name: z.string().min(1),
  username: z.string().min(1),
  email: z.string().min(1),
});

const jwtPayloadSchema = jwtPayloadBaseSchema.extend({
  exp: z.number().int(),
});

export type JwtPayloadInput = z.infer<typeof jwtPayloadBaseSchema>;
export type JwtPayload = z.infer<typeof jwtPayloadSchema>;

export type JwtEnv = {
  Variables: {
    jwtPayload: JwtPayload;
  };
};

declare module "hono" {
  interface ContextVariableMap {
    jwtPayload: JwtPayload;
  }
}

function parseBearer(authHeader?: string | null): string | undefined {
  if (!authHeader) return undefined;
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return m?.[1];
}

function requireJwtFromCookie(opts: {
  secret: string;
  cookieName: (typeof AUTH_COOKIES)[keyof typeof AUTH_COOKIES];
  cookieGetter: (c: any) => string | undefined;
}): MiddlewareHandler<JwtEnv> {
  return async (c, next) => {
    const fromCookie = opts.cookieGetter(c);
    const fromHeader = parseBearer(c.req.header("authorization"));
    const token = fromCookie || fromHeader;

    if (!token) return c.api.error("Missing token", 401);

    try {
      const payload = jwtPayloadSchema.parse(await verify(token, opts.secret));

      c.set("jwtPayload", payload);

      return await next();
    } catch {
      return c.api.error("Invalid or expired token", 401);
    }
  };
}

export const requireAccessToken: MiddlewareHandler<JwtEnv> = requireJwtFromCookie({
  secret: ACCESS_TOKEN_SECRET,
  cookieName: AUTH_COOKIES.access,
  cookieGetter: getAccessTokenFromCookie,
});

export const requireRefreshToken: MiddlewareHandler<JwtEnv> = requireJwtFromCookie({
  secret: REFRESH_TOKEN_SECRET,
  cookieName: AUTH_COOKIES.refresh,
  cookieGetter: getRefreshTokenFromCookie,
});

export async function createAccessToken(payload: JwtPayloadInput) {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL;
  return await sign({ ...payload, exp }, ACCESS_TOKEN_SECRET);
}

export async function createRefreshToken(payload: JwtPayloadInput) {
  const exp = Math.floor(Date.now() / 1000) + REFRESH_TOKEN_TTL;
  return await sign({ ...payload, exp }, REFRESH_TOKEN_SECRET);
}
