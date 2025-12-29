import { relations } from "drizzle-orm";
import { pgTable, varchar, integer, uniqueIndex } from "drizzle-orm/pg-core";
import { finances } from "./finance.model";


export const financeCategories = pgTable(
  "finance_categories",
  {
    id: integer("finance_category_id").primaryKey().generatedAlwaysAsIdentity(),
    name: varchar("name", { length: 255 }).notNull(),
  },
  (t) => [
    uniqueIndex("finance_categories_name").on(t.name),
  ]
);
export const financeCategoriesRelations = relations(financeCategories, ({ many }) => ({
  finance: many(finances),
}));