import { users } from "@/modules/user/models/user.model";
import { relations } from "drizzle-orm";
import { boolean, pgEnum, pgTable, varchar, integer, index, timestamp, date, uniqueIndex, bigint } from "drizzle-orm/pg-core";
import { use } from "hono/jsx";
import { news } from "./news.model";
import { tags } from "./tag.model";



export const newsTags = pgTable("news_tag", {
  id: integer("news_tag_id").primaryKey().generatedAlwaysAsIdentity(),
  newsId: integer("news_id")
    .notNull()
    .references(() => news.id, { onDelete: "cascade", onUpdate: "cascade" }),
  tagId: integer("tag_id")
    .notNull()
    .references(() => tags.id, { onDelete: "cascade", onUpdate: "cascade" }),
  createdAt: timestamp("created_at").defaultNow(),
});



export const newsTagRelations = relations(newsTags, ({ one }) => ({
  news: one(news, {
    fields: [newsTags.newsId],
    references: [news.id],
  }),
  tag: one(tags, {
    fields: [newsTags.tagId],
    references: [tags.id],
  }),
}));
