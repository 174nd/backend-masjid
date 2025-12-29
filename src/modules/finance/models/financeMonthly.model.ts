import { pgTable, integer, uniqueIndex, bigint } from "drizzle-orm/pg-core";

export const financeMonthly = pgTable(
  "finance_monthly",
  {
    id: integer("finance_monthly_id").primaryKey().generatedAlwaysAsIdentity(),
    year: integer("year").notNull(),
    month: integer("month").notNull(),
    balance: bigint("balance", { mode: "number" }).notNull().default(0),
    totalIn: bigint("total_in", { mode: "number" }).notNull().default(0),
    totalOut: bigint("total_out", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    uniqueIndex("finance_monthly_year_month").on(t.year, t.month),
  ]
);