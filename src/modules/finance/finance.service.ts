import { and, asc, desc, eq, gt, gte, lt, lte, or, sql } from "drizzle-orm";
import { finances } from "./models/finance.model";
import { db, DbTx } from "@/config/database";
import { createPgRead } from "@/utils/crudpg";
import { checkUserExistById } from "../user/user.service";
import { financeMonthly } from "./models/financeMonthly.model";
import { financeCategories } from "./models/financeCategory.model";

type FinanceInsert = typeof finances.$inferInsert;
type FinanceSelect = typeof finances.$inferSelect;
type FinanceMonthlySelect = typeof financeMonthly.$inferSelect;

type MonthKey = { year: number; month: number };

async function ensureCategoryExists(tx: DbTx, categoryId: number) {
  const [row] = await tx
    .select({ id: financeCategories.id })
    .from(financeCategories)
    .where(eq(financeCategories.id, categoryId));

  if (!row) throw new Error("Kategori tidak ditemukan");
}

export const financeService = createPgRead(
  finances,
  [
    {
      table: financeCategories,
      alias: "financeCategory",
      on: [finances.categoryId, financeCategories.id],
      select: { name: financeCategories.name },
      cardinality: "one",
    },

  ],
  {
    pk: "id",
    searchable: ["category", "description"],
    exclude: ["userId", "categoryId"],
    nest: true,
  }
);

export async function getFinanceMonthlyRange(range: { start: MonthKey; end: MonthKey }): Promise<FinanceMonthlySelect[]> {
  const start = range.start;
  const end = range.end;

  const startExpr = or(
    gt(financeMonthly.year, start.year),
    and(eq(financeMonthly.year, start.year), gte(financeMonthly.month, start.month))
  );
  const endExpr = or(
    lt(financeMonthly.year, end.year),
    and(eq(financeMonthly.year, end.year), lte(financeMonthly.month, end.month))
  );

  return await db
    .select()
    .from(financeMonthly)
    .where(and(startExpr, endExpr))
    .orderBy(asc(financeMonthly.year), asc(financeMonthly.month));
}


export async function insertFinanceData(data: FinanceInsert, userId: number) {
  const isExist = await checkUserExistById(userId);
  if (!isExist) throw new Error("User does not exist");

  return await db.transaction(async (tx) => {
    await ensureCategoryExists(tx, data.categoryId);

    const [inserted] = await tx
      .insert(finances)
      .values({ ...data, userId })
      .returning();


    if (!inserted) throw new Error("Finance not created");

    const monthKey = getMonthKey(inserted.transactionDate);
    const delta = getMonthlyDelta(inserted.transactionType, inserted.amount);
    console.log("Inserted finance:", monthKey,
      delta);

    await applyMonthlyDelta(tx, {
      year: monthKey.year,
      month: monthKey.month,
      deltaIn: delta.deltaIn,
      deltaOut: delta.deltaOut,
    });

    return inserted;
  });
}

export async function updateFinanceData(id: number, data: Partial<FinanceInsert>, userId: number) {
  const isExist = await checkUserExistById(userId);
  if (!isExist) throw new Error("User does not exist");

  return await db.transaction(async (tx) => {
    const [current] = await tx.select().from(finances).where(eq(finances.id, id));
    if (!current) throw new Error("Finance not found");

    const categoryId = data.categoryId ?? current.categoryId;
    await ensureCategoryExists(tx, categoryId);

    const [updated] = await tx
      .update(finances)
      .set({ ...data, userId })
      .where(eq(finances.id, id))
      .returning();

    if (!updated) throw new Error("Finance not found");

    const previousKey = getMonthKey(current.transactionDate);
    const nextKey = getMonthKey(updated.transactionDate);
    const previousDelta = getMonthlyDelta(current.transactionType, current.amount);
    const nextDelta = getMonthlyDelta(updated.transactionType, updated.amount);

    const shouldUpdateSummary =
      current.userId !== updated.userId ||
      previousKey.year !== nextKey.year ||
      previousKey.month !== nextKey.month ||
      previousDelta.deltaIn !== nextDelta.deltaIn ||
      previousDelta.deltaOut !== nextDelta.deltaOut;

    if (shouldUpdateSummary) {
      await applyMonthlyDelta(tx, {
        year: previousKey.year,
        month: previousKey.month,
        deltaIn: -previousDelta.deltaIn,
        deltaOut: -previousDelta.deltaOut,
      });

      await applyMonthlyDelta(tx, {
        year: nextKey.year,
        month: nextKey.month,
        deltaIn: nextDelta.deltaIn,
        deltaOut: nextDelta.deltaOut,
      });
    }

    return updated;
  });
}

export async function deleteFinanceData(id: number) {
  return await db.transaction(async (tx) => {
    const [deleted] = await tx.delete(finances).where(eq(finances.id, id)).returning();
    if (!deleted) throw new Error("Finance not found");

    const monthKey = getMonthKey(deleted.transactionDate);
    const delta = getMonthlyDelta(deleted.transactionType, deleted.amount);

    await applyMonthlyDelta(tx, {
      year: monthKey.year,
      month: monthKey.month,
      deltaIn: -delta.deltaIn,
      deltaOut: -delta.deltaOut,
    });

    return deleted;
  });
}

function getMonthKey(value: FinanceInsert["transactionDate"]): MonthKey {

  const [yearStr, monthStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (Number.isFinite(year) && Number.isFinite(month)) {
    return { year, month };
  }

  const parsed = new Date(value as string);
  if (!Number.isNaN(parsed.getTime())) {
    return { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1 };
  }

  throw new Error("Invalid transaction date");
}

function getMonthlyDelta(transactionType: FinanceSelect["transactionType"], amount: number) {
  if (transactionType === "Out") {
    return { deltaIn: 0, deltaOut: amount };
  }
  return { deltaIn: amount, deltaOut: 0 };
}

async function getPreviousBalance(tx: DbTx, year: number, month: number) {
  const [row] = await tx
    .select({ balance: financeMonthly.balance })
    .from(financeMonthly)
    .where(or(lt(financeMonthly.year, year), and(eq(financeMonthly.year, year), lt(financeMonthly.month, month))))
    .orderBy(desc(financeMonthly.year), desc(financeMonthly.month))
    .limit(1);

  return row?.balance ?? 0;
}

async function shiftBalancesAfter(tx: DbTx, year: number, month: number, delta: number) {
  if (delta === 0) return;
  const laterExpr = or(
    gt(financeMonthly.year, year),
    and(eq(financeMonthly.year, year), gt(financeMonthly.month, month))
  );

  await tx
    .update(financeMonthly)
    .set({
      balance: sql`${financeMonthly.balance} + ${delta}`,
    })
    .where(laterExpr);
}

async function applyMonthlyDelta(
  tx: DbTx,
  input: { year: number; month: number; deltaIn: number; deltaOut: number }
) {
  const { year, month, deltaIn, deltaOut } = input;

  if (deltaIn === 0 && deltaOut === 0) return;

  const keyFilter = and(eq(financeMonthly.year, year), eq(financeMonthly.month, month));
  const netDelta = deltaIn - deltaOut;

  const [existing] = await tx.select({ id: financeMonthly.id }).from(financeMonthly).where(keyFilter);
  if (!existing) {
    if (deltaIn < 0 || deltaOut < 0) throw new Error("Finance monthly summary not found");

    const previousBalance = await getPreviousBalance(tx, year, month);
    await tx.insert(financeMonthly).values({
      year,
      month,
      totalIn: deltaIn,
      totalOut: deltaOut,
      balance: previousBalance + netDelta,
    });

    await shiftBalancesAfter(tx, year, month, netDelta);
    return;
  }

  await tx
    .update(financeMonthly)
    .set({
      totalIn: sql`${financeMonthly.totalIn} + ${deltaIn}`,
      totalOut: sql`${financeMonthly.totalOut} + ${deltaOut}`,
      balance: sql`${financeMonthly.balance} + ${netDelta}`,
    })
    .where(keyFilter);

  await shiftBalancesAfter(tx, year, month, netDelta);
}
