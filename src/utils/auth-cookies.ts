// src/utils/auth-cookies.ts
import { AUTH_COOKIES } from "@/config/auth";
import type { Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";

export type SameSite = "Strict" | "Lax" | "None";

type CookieBaseOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: SameSite;
  domain?: string;
};

function isProd() {
  return process.env.NODE_ENV === "production";
}

/**
 * Jika FE beda domain dan butuh cookie terkirim cross-site:
 * set AUTH_COOKIE_SAMESITE=None dan pastikan secure=true (HTTPS).
 */
function resolveSameSite(): SameSite {
  const env = (process.env.AUTH_COOKIE_SAMESITE || "").toLowerCase();
  if (env === "none") return "None";
  if (env === "strict") return "Strict";
  return "Lax";
}

function resolveSecure(sameSite: SameSite) {
  // SameSite=None wajib Secure=true (browser requirement)
  if (sameSite === "None") return true;
  const raw = process.env.AUTH_COOKIE_SECURE;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return isProd();
}

function baseCookieOptions(): CookieBaseOptions {
  const sameSite = resolveSameSite();
  const secure = resolveSecure(sameSite);

  const domain = process.env.AUTH_COOKIE_DOMAIN || undefined;

  return {
    httpOnly: true,
    secure,
    sameSite,
    domain,
  };
}

export function getAccessTokenFromCookie(c: Context): string | undefined {
  return getCookie(c, AUTH_COOKIES.access);
}

export function getRefreshTokenFromCookie(c: Context): string | undefined {
  return getCookie(c, AUTH_COOKIES.refresh);
}

/**
 * Set access+refresh token cookies.
 * - access cookie: path "/"
 * - refresh cookie: path "/auth" (lebih ketat)
 */
export function setAuthCookies(
  c: Context,
  params: {
    accessToken: string;
    refreshToken: string;
    accessMaxAgeSec: number; // contoh: 15*60
    refreshMaxAgeSec: number; // contoh: 7*24*60*60
  }
) {
  const base = baseCookieOptions();

  setCookie(c, AUTH_COOKIES.access, params.accessToken, {
    ...base,
    path: "/",
    maxAge: params.accessMaxAgeSec,
  });

  setCookie(c, AUTH_COOKIES.refresh, params.refreshToken, {
    ...base,
    path: "/auth",
    maxAge: params.refreshMaxAgeSec,
  });
}

/**
 * Hapus cookie access+refresh token.
 * Harus konsisten dengan `path` saat setCookie.
 */
export function clearAuthCookies(c: Context) {
  const base = baseCookieOptions();

  deleteCookie(c, AUTH_COOKIES.access, { ...base, path: "/" });
  deleteCookie(c, AUTH_COOKIES.refresh, { ...base, path: "/auth" });
}
