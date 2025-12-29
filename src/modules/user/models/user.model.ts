import { finances } from "@/modules/finance/models/finance.model";
import { relations } from "drizzle-orm";
import { boolean, pgEnum, pgTable, varchar, integer, index, timestamp } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("role", ["SuperAdmin", "Admin"]);

export const users = pgTable(
  "users",
  {
    id: integer("user_id").primaryKey().generatedAlwaysAsIdentity(),
    name: varchar("name", { length: 100 }).notNull(),
    username: varchar("username", { length: 100 }).notNull(),
    email: varchar("email", { length: 150 }).notNull(),
    password: varchar("password", { length: 255 }).notNull(),
    role: userRoleEnum("role").default("Admin").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("username").on(t.username), index("email").on(t.email)]
);

export const usersRelations = relations(users, ({ many }) => ({
  finances: many(finances),
}));