import { Hono } from "hono";
import { createAccessToken, createRefreshToken, requireAccessToken, requireRefreshToken } from "@/middleware/auth";
import { HTTPException } from "hono/http-exception";
import { changePasswordSchema, loginSchema } from "./auth.schema";
import { changePasswordUser, getUserLogin } from "@/modules/user/user.service";
import { clearAuthCookies, setAuthCookies } from "@/utils/auth-cookies";
import { ACCESS_TOKEN_TTL, REFRESH_TOKEN_TTL } from "@/config/auth";
import { validateMiddleware } from "@/middleware/zodFormatter";

const refreshTokens: string[] = [];
export const authRoutes = new Hono()
  .post("/login", validateMiddleware(loginSchema), async (c) => {
    try {
      const { username, password } = c.var.validated.body;
      const data = await getUserLogin(username, password);

      const payload = { userId: data.id, name: data.name, username: data.username, email: data.email };

      const accessToken = await createAccessToken(payload);
      const refreshToken = await createRefreshToken(payload);

      setAuthCookies(c, {
        accessToken,
        refreshToken,
        accessMaxAgeSec: ACCESS_TOKEN_TTL,
        refreshMaxAgeSec: REFRESH_TOKEN_TTL,
      });

      refreshTokens.push(refreshToken);
      return c.api.success(data, "success login!");
    } catch (error: Error | any) {
      return c.api.error(error?.message ?? "Change password failed", error?.status ?? 400);
    }
  })
  .patch("/change-password", requireAccessToken, validateMiddleware(changePasswordSchema), async (c) => {
    try {
      const payload = c.var.validated.body;
      const data = await changePasswordUser({ oldPassword: payload.oldPassword, newPassword: payload.newPassword, userId: c.var.jwtPayload.userId });
      return c.api.success(data, "change password success!");
    } catch (error: Error | any) {
      return c.api.error(error?.message ?? "Change password failed", error?.status ?? 400);
    }
  })
  .get("/userinfo", requireAccessToken, async (c) => {
    const payload = c.var.jwtPayload;
    return c.api.success(payload, "success get info!");
  })
  .get("/refresh", requireRefreshToken, async (c) => {
    try {
      const payload = c.var.jwtPayload;
      const newAccessToken = await createAccessToken(payload);
      const newRefreshToken = await createRefreshToken(payload);

      setAuthCookies(c, {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        accessMaxAgeSec: ACCESS_TOKEN_TTL,
        refreshMaxAgeSec: REFRESH_TOKEN_TTL,
      });

      return c.api.success({ payload }, "success refresh token!");
    } catch (error: Error | any) {
      return c.api.error(error?.message ?? "Refresh token expired or invalid", error?.status ?? 403);
    }
  })
  .get("/logout", requireAccessToken, async (c) => {
    try {
      const payload = c.var.jwtPayload;
      clearAuthCookies(c);
      return c.api.success({ payload }, "success logout!");
    } catch (error: Error | any) {
      return c.api.error(error?.message ?? "Refresh token expired or invalid", error?.status ?? 403);
    }
  });
