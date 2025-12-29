import { relations } from "drizzle-orm";
import { boolean, pgTable, varchar, integer, index, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { news } from "./news.model";

export const newsSlug = pgTable(
  "news_slug",
  {
    id: integer("news_slug_id").primaryKey().generatedAlwaysAsIdentity(),
    newsId: integer("news_id")
      .notNull()
      .references(() => news.id, { onDelete: "cascade", onUpdate: "cascade" }),
    slug: varchar("slug", { length: 255 }).notNull(),
    isCurrent: boolean("is_current").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("news_slug_slug").on(t.slug),
    index("news_slug_news_id").on(t.newsId),
  ]
);

export const newsSlugRelations = relations(newsSlug, ({ one }) => ({
  news: one(news, {
    fields: [newsSlug.newsId],
    references: [news.id],
  }),
}));
