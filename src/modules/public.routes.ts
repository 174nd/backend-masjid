import { Hono } from "hono";

import { streamObjectResponse } from "@/utils/s3";
import { financeService, getFinanceMonthlyRange } from "@/modules/finance/finance.service";
import { getNewsById, getNewsBySlug, newsService } from "@/modules/news/news.service";
import { createGetDataOptionsFromRequest } from "@/utils/crudpg";
import z from "zod";

function sanitizeObjectKey(key: string) {
  const cleaned = (key || "").replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("..")) throw new Error("Invalid objectKey");
  return cleaned;
}

type MonthKey = { year: number; month: number };

function shiftMonth(year: number, month: number, delta: number): MonthKey {
  const total = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12 + 12) % 12;
  return { year: nextYear, month: nextMonth + 1 };
}

function getLastMonthsRange(count: number) {
  if (!Number.isInteger(count) || count <= 0) {
    throw new Error("Jumlah bulan tidak valid");
  }
  const now = new Date();
  const end = { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
  const start = shiftMonth(end.year, end.month, -(count - 1));
  return { start, end };
}

export const publicRoutes = new Hono()
  .get("/finance/monthly/last-6", async (c) => {
    try {
      const range = getLastMonthsRange(6);
      const result = await getFinanceMonthlyRange(range);
      return c.api.success(result, "Finance monthly retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 400);
    }
  })
  .get("/finance/monthly/current", async (c) => {
    try {
      const now = new Date();
      const range = {
        start: { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 },
        end: { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 },
      };
      const result = await getFinanceMonthlyRange(range);
      return c.api.success(result, "Finance monthly retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 400);
    }
  })
  .get("/finance", async (c) => {
    try {
      const now = new Date();
      const year = now.getUTCFullYear();
      const month = now.getUTCMonth();
      const start = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
      const options = createGetDataOptionsFromRequest(c.req);
      const result = await financeService.getData({
        ...options,
        filters: {
          ...(options.filters || {}),
          transactionDate: { gte: start, lte: end },
        },
      });
      return c.api.success(result.data, "Finances retrieved successfully.", 200, result.pagination);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .get("/news", async (c) => {
    try {
      const query = createGetDataOptionsFromRequest(c.req);
      console.log("query", query);
      const result = await newsService.getData(query);
      return c.api.success(result.data, "News retrieved successfully.", 200, result.pagination);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .get("/news/slug/:slug", async (c) => {
    try {
      const slug = c.req.param("slug");
      const result = await getNewsBySlug(slug);
      if (result.redirect) {
        return c.redirect(`/news/slug/${result.redirect}`, 301);
      }
      if (!result.data) return c.api.error("News not found", 404);
      return c.api.success(result.data, "News retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .get("/news/:id", async (c) => {
    try {
      const id = z.number().parse(parseInt(c.req.param("id")));
      const result = await getNewsById(id);
      if (!result) return c.api.error("News not found", 404);
      return c.api.success(result, "News retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  });
