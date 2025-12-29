import { Context, Hono } from "hono";

import { z } from "zod";
import { insertFinanceData, updateFinanceData, financeService, deleteFinanceData, getFinanceMonthlyRange } from "./finance.service";
import { insertFinanceSchema, updateFinanceSchema, financeMonthlyQuerySchema } from "./finance.schema";
import { createGetDataOptionsFromRequest } from "@/utils/crudpg";
import { validateMiddleware } from "@/middleware/zodFormatter";
import { requireAccessToken } from "@/middleware/auth";
import { db } from "@/config/database";
import { financeCategories } from "./models/financeCategory.model";

type MonthKey = { year: number; month: number };

const isValidMonth = (month: number) => Number.isInteger(month) && month >= 1 && month <= 12;

function parseMonthString(value: string): MonthKey {
  const [yearStr, monthStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isInteger(year) || year <= 0 || !isValidMonth(month)) {
    throw new Error("Format bulan harus YYYY-MM dengan bulan 01-12");
  }
  return { year, month };
}

function compareMonthKey(a: MonthKey, b: MonthKey) {
  if (a.year !== b.year) return a.year - b.year;
  return a.month - b.month;
}

function resolveMonthRange(query: { year?: number; month?: number; from?: string; to?: string }) {
  const { year, month, from, to } = query;

  if (year !== undefined || month !== undefined) {
    if (year === undefined || month === undefined) {
      throw new Error("year dan month wajib diisi bersama");
    }
    if (!Number.isInteger(year) || year <= 0 || !isValidMonth(month)) {
      throw new Error("year atau month tidak valid");
    }
    return { start: { year, month }, end: { year, month } };
  }

  if (!from && !to) {
    throw new Error("Isi year+month atau from/to");
  }

  const start = from ? parseMonthString(from) : parseMonthString(to as string);
  const end = to ? parseMonthString(to) : parseMonthString(from as string);

  if (compareMonthKey(start, end) > 0) {
    throw new Error("from tidak boleh lebih besar dari to");
  }

  return { start, end };
}

export const financeRoutes = new Hono()
  .use("*", requireAccessToken)
  .get("/", async (c) => {
    try {
      const result = await financeService.getData(createGetDataOptionsFromRequest(c.req));
      return c.api.success(result.data, "Finance retrieved successfully.", 200, result.pagination);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .get("/monthly", validateMiddleware(financeMonthlyQuerySchema), async (c) => {
    try {
      const range = resolveMonthRange(c.var.validated.query);
      const result = await getFinanceMonthlyRange(range);
      return c.api.success(result, "Finance monthly retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 400);
    }
  })
  .get("/categories", async (c) => {
    try {
      const result = await db.select().from(financeCategories);
      return c.api.success(result, "Finance categories retrieved successfully.", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .post("/", validateMiddleware(insertFinanceSchema), async (c) => {
    try {
      const userId = c.var.jwtPayload.userId;
      const body = c.var.validated.body;
      const result = await insertFinanceData({ ...body, userId }, userId);
      return c.api.success(result, "Finance created successfully", 201);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 404);
    }
  })
  .patch("/:id", validateMiddleware(updateFinanceSchema), async (c) => {
    try {
      const {
        body,
        params: { id },
      } = c.var.validated;

      const userId = c.var.jwtPayload.userId;
      const result = await updateFinanceData(id, body, userId);
      return c.api.success(result, "Finance updated successfully", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 404);
    }
  })
  .delete("/:id", async (c) => {
    try {
      const id = z.number().parse(parseInt(c.req.param("id")));

      const deletedFinance = await deleteFinanceData(id);
      return c.api.success(deletedFinance, "Finance deleted successfully", 204);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  });
