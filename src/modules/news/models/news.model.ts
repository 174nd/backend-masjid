import { users } from "@/modules/user/models/user.model";
import { relations } from "drizzle-orm";
import { text, pgEnum, pgTable, varchar, integer, index, timestamp, boolean } from "drizzle-orm/pg-core";
import { newsSlug } from "./newsSlug.model";
import { newsTags } from "./newsTag.model";

export const newsTransactionType = pgEnum("transaction_type", ["In", "Out"]);

export const news = pgTable(
  "news",
  {
    id: integer("news_id").primaryKey().generatedAlwaysAsIdentity(),
    coverUrl: varchar("cover_url", { length: 255 }).notNull(),
    isPinned: boolean("is_pinned").default(false).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    description: varchar("description", { length: 255 }).notNull(),
    content: text("content").notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade", onUpdate: "cascade" }),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("created_at").on(t.createdAt)]
);

export const newsRelations = relations(news, ({ one, many }) => ({
  user: one(users, {
    fields: [news.userId],
    references: [users.id],
  }),
  newsSlug: many(newsSlug),
  newsTags: many(newsTags),
}));