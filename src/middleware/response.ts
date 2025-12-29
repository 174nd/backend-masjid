import { CustomResponseHelpers, getResponseHelpers } from "@/utils/response";
import { Context, Next } from "hono";

declare module "hono" {
  interface Context {
    api: CustomResponseHelpers;
  }
}

export const responseMiddleware = async (c: Context, next: Next) => {
  c.api = getResponseHelpers(c);
  await next();
};