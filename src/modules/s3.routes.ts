import { Hono } from "hono";

import { streamObjectResponse } from "@/utils/s3";

function sanitizeObjectKey(key: string) {
  const cleaned = (key || "").replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("..")) throw new Error("Invalid objectKey");
  return cleaned;
}

export const s3Routes = new Hono()
  .get("/stream/:objectKey{.+}", async (c) => {
    try {
      const rawKey = c.req.param("objectKey");
      const objectKey = sanitizeObjectKey(rawKey);

      // inline true cocok untuk gambar/pdf
      return await streamObjectResponse(objectKey, {
        inline: true,
        cacheControl: "public, max-age=3600",
      });
    } catch (e: any) {
      const http = e?.$metadata?.httpStatusCode;
      if (http === 404) return c.api.error("file tidak ditemukan", 404);
      return c.api.error(e?.message || "gagal stream file", 400);
    }
  });
