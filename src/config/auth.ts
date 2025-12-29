export const ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || "…";
export const REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || "…";

// default expiration (dalam detik)
export const ACCESS_TOKEN_TTL = 60 * 120; // 15 menit
export const REFRESH_TOKEN_TTL = 60 * 60 * 24 * 7; // 7 hari

export const AUTH_COOKIES = {
  access: process.env.ACCESS_TOKEN_COOKIE || "174ndAccessToken",
  refresh: process.env.REFRESH_TOKEN_COOKIE || "174ndRefreshToken",
};
