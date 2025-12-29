import { users } from "@/modules/user/models/user.model";
import { relations } from "drizzle-orm";
import { boolean, pgEnum, pgTable, varchar, integer, index, timestamp, date, uniqueIndex, bigint } from "drizzle-orm/pg-core";
import { financeCategories } from "./financeCategory.model";

export const financeTransactionType = pgEnum("transaction_type", ["In", "Out"]);

export const finances = pgTable(
  "finances",
  {
    id: integer("finance_id").primaryKey().generatedAlwaysAsIdentity(),
    transactionDate: date("transaction_date").notNull(),
    transactionType: financeTransactionType("transaction_type").default("In").notNull(),
    ref: varchar("referance", { length: 255 }).notNull(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => financeCategories.id, { onDelete: "cascade", onUpdate: "cascade" }),
    description: varchar("description", { length: 255 }).notNull(),
    amount: integer("amount").notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade", onUpdate: "cascade" }),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("transaction_date").on(t.transactionDate)]
);

export const financesRelations = relations(finances, ({ one }) => ({
  category: one(financeCategories, {
    fields: [finances.categoryId],
    references: [financeCategories.id],
  }),
  user: one(users, {
    fields: [finances.userId],
    references: [users.id],
  }),
}));
