import { Context, Hono } from "hono";

import { z } from "zod";
import { insertNewsData, updateNewsData, newsService, deleteNewsData, getNewsBySlug, getNewsById } from "./news.service";
import { insertNewsSchema, updateNewsSchema } from "./news.schema";
import { createGetDataOptionsFromRequest } from "@/utils/crudpg";
import { validateMiddleware } from "@/middleware/zodFormatter";
import { requireAccessToken } from "@/middleware/auth";
import { db } from "@/config/database";
import { tags } from "./models/tag.model";


export const newsRoutes = new Hono()
  .use("*", requireAccessToken)
  .get("/", async (c: Context) => {
    try {
      const result = await newsService.getData(createGetDataOptionsFromRequest(c.req));
      return c.api.success(result.data, "Newss retrieved successfully.", 200, result.pagination);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .get("/slug/:slug", async (c) => {
    try {
      const slug = c.req.param("slug");
      const result = await getNewsBySlug(slug);
      if (result.redirect) {
        return c.redirect(`/news/slug/${result.redirect}`, 301);
      }
      if (!result.data) return c.api.error("News not found", 404);
      return c.api.success(result.data, "News retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 404);
    }
  })
  .get("/tags", async (c) => {
    try {
      const result = await db.select().from(tags);
      return c.api.success(result, "Tags retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .get("/:id", async (c) => {
    try {
      const id = z.number().parse(parseInt(c.req.param("id")));
      const result = await getNewsById(id);
      if (!result) return c.api.error("News not found", 404);
      return c.api.success(result, "News retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .post("/", validateMiddleware(insertNewsSchema), async (c) => {
    try {
      const userId = c.var.jwtPayload.userId;
      const body = c.var.validated.body;
      const result = await insertNewsData(body, userId);
      return c.api.success(result, "News created successfully", 201);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 404);
    }
  })
  .patch("/:id", validateMiddleware(updateNewsSchema), async (c) => {
    try {
      const {
        body,
        params: { id },
      } = c.var.validated;

      const userId = c.var.jwtPayload.userId;
      const result = await updateNewsData(id, body, userId);
      return c.api.success(result, "News updated successfully", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 404);
    }
  })
  .delete("/:id", async (c) => {
    try {
      const id = z.number().parse(parseInt(c.req.param("id")));

      const deletedNews = await deleteNewsData(id);
      return c.api.success(deletedNews, "News deleted successfully", 204);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  });
