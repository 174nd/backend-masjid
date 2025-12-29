import { relations } from "drizzle-orm";
import { pgTable, varchar, integer, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { newsTags } from "./newsTag.model";


export const tags = pgTable(
  "tags",
  {
    id: integer("tag_id").primaryKey().generatedAlwaysAsIdentity(),
    name: varchar("name", { length: 255 }).notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("tag_name").on(t.name),
  ]
);

export const tagRelations = relations(tags, ({ many }) => ({
  newsTags: many(newsTags),
}));

