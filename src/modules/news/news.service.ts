import { and, eq, inArray, is, like } from "drizzle-orm";
import { news } from "./models/news.model";
import { newsSlug } from "./models/newsSlug.model";
import { newsTags } from "./models/newsTag.model";
import { tags as tagsTable } from "./models/tag.model";
import { db, DbTx } from "@/config/database";
import { createPgRead } from "@/utils/crudpg";
import { deleteObject, uploadDataUri } from "@/utils/s3";
import { checkUserExistById } from "../user/user.service";
import { users } from "../user/models/user.model";

type NewsInsert = typeof news.$inferInsert;

type NewsCreateInput = {
  title: string;
  description: string;
  content: string;
  coverDataUri: string;
  tags: number[];
};

type NewsUpdateInput = {
  title?: string;
  content?: string;
  coverDataUri?: string;
  tags?: number[];
};

const isAllowedImageType = (contentType: string) => contentType.startsWith("image/");

function normalizeTagIds(tagIds: number[]) {
  return Array.from(new Set(tagIds));
}

function slugify(value: string) {
  const normalized = (value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "");
  return normalized || "news";
}

async function buildUniqueSlug(tx: DbTx, title: string) {
  const base = slugify(title);
  const rows = await tx
    .select({ slug: newsSlug.slug })
    .from(newsSlug)
    .where(like(newsSlug.slug, `${base}%`));

  const re = new RegExp(`^${base}(?:-(\\d+))?$`);
  let maxSuffix = 0;
  let hasBase = false;

  for (const row of rows) {
    const match = re.exec(row.slug);
    if (!match) continue;
    if (!match[1]) {
      hasBase = true;
      continue;
    }
    const num = Number(match[1]);
    if (Number.isFinite(num)) maxSuffix = Math.max(maxSuffix, num);
  }

  if (!hasBase) return base;
  return `${base}-${maxSuffix + 1}`;
}

async function ensureTagsExist(tx: DbTx, tagIds: number[]) {
  if (!tagIds.length) return;
  const rows = await tx
    .select({ id: tagsTable.id })
    .from(tagsTable)
    .where(inArray(tagsTable.id, tagIds));

  const existing = new Set(rows.map((row) => row.id));
  const missing = tagIds.filter((id) => !existing.has(id));
  if (missing.length) {
    throw new Error(`Tag tidak ditemukan: ${missing.join(", ")}`);
  }
}

export const newsService = createPgRead(
  news,
  [
    {
      table: users,
      alias: "users",
      on: [news.userId, users.id],
      select: { name: users.name, email: users.email },
      cardinality: "one",
    },

    {
      table: newsSlug,
      alias: "newsSlug",
      on: [news.id, newsSlug.newsId],
      select: { slug: newsSlug.slug, isCurrent: newsSlug.isCurrent },
      cardinality: "many",
    },
    {
      table: newsTags,
      alias: "newsTags",
      on: [news.id, newsTags.newsId],
      select: { tagId: newsTags.tagId },
      cardinality: "many",
      childPk: newsTags.tagId,
    },
    {
      table: tagsTable,
      alias: "tags",
      parent: "newsTags",
      on: [newsTags.tagId, tagsTable.id],
      select: { name: tagsTable.name },
      cardinality: "one",
      childPk: tagsTable.id,
    },

  ],
  {
    pk: "id",
    searchable: ["title"],
    exclude: ['content'],
    nest: true,
  }
);

export async function getNewsBySlug(slug: string) {
  const [slugRow] = await db.select().from(newsSlug).where(eq(newsSlug.slug, slug));
  if (!slugRow) return { data: null, redirect: null };

  if (!slugRow.isCurrent) {
    const [currentSlug] = await db
      .select({ slug: newsSlug.slug })
      .from(newsSlug)
      .where(and(eq(newsSlug.newsId, slugRow.newsId), eq(newsSlug.isCurrent, true)));

    if (currentSlug) {
      return { data: null, redirect: currentSlug.slug };
    }
  }

  const [newsRow] = await db.select().from(news).where(eq(news.id, slugRow.newsId));
  if (!newsRow) return { data: null, redirect: null };

  const tagRows = await db
    .select({ id: tagsTable.id, name: tagsTable.name })
    .from(newsTags)
    .innerJoin(tagsTable, eq(newsTags.tagId, tagsTable.id))
    .where(eq(newsTags.newsId, newsRow.id));

  return {
    data: {
      ...newsRow,
      slug: slugRow.slug,
      tags: tagRows,
    },
    redirect: null,
  };
}

export async function getNewsById(id: number) {
  const [newsRow] = await db.select().from(news).where(eq(news.id, id));
  if (!newsRow) return null;

  const [slugRow] = await db
    .select({ slug: newsSlug.slug })
    .from(newsSlug)
    .where(and(eq(newsSlug.newsId, id), eq(newsSlug.isCurrent, true)));

  const tagRows = await db
    .select({ id: tagsTable.id, name: tagsTable.name })
    .from(newsTags)
    .innerJoin(tagsTable, eq(newsTags.tagId, tagsTable.id))
    .where(eq(newsTags.newsId, newsRow.id));

  return {
    ...newsRow,
    slug: slugRow?.slug ?? null,
    tags: tagRows,
  };
}

export async function insertNewsData(data: NewsCreateInput, userId: number) {
  const isExist = await checkUserExistById(userId);
  if (!isExist) throw new Error("User does not exist");

  const tagIds = normalizeTagIds(data.tags);

  return await db.transaction(async (tx) => {
    await ensureTagsExist(tx, tagIds);

    const upload = await uploadDataUri({
      path: "news/cover",
      dataUri: data.coverDataUri,
      allowedContentTypes: isAllowedImageType,
    });

    const [inserted] = await tx
      .insert(news)
      .values({
        title: data.title,
        description: data.description,
        content: data.content,
        coverUrl: upload.objectKey,
        userId,
      })
      .returning();

    if (!inserted) throw new Error("News not created");

    const slugValue = await buildUniqueSlug(tx, data.title);
    await tx.insert(newsSlug).values({
      newsId: inserted.id,
      slug: slugValue,
      isCurrent: true,
    });

    if (tagIds.length) {
      await tx.insert(newsTags).values(
        tagIds.map((tagId) => ({
          newsId: inserted.id,
          tagId,
        }))
      );
    }

    return inserted;
  });
}

export async function updateNewsData(id: number, data: NewsUpdateInput, userId: number) {
  const isExist = await checkUserExistById(userId);
  if (!isExist) throw new Error("User does not exist");

  const result = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(news).where(eq(news.id, id));
    if (!current) throw new Error("News not found");

    let coverUrl = current.coverUrl;
    let shouldDeleteCover = false;
    if (data.coverDataUri) {
      const upload = await uploadDataUri({
        path: "news/cover",
        dataUri: data.coverDataUri,
        allowedContentTypes: isAllowedImageType,
      });
      coverUrl = upload.objectKey;
      shouldDeleteCover = coverUrl !== current.coverUrl;
    }

    const updateData: Partial<NewsInsert> = {
      userId,
      ...(data.title ? { title: data.title } : {}),
      ...(data.content ? { content: data.content } : {}),
      ...(data.coverDataUri ? { coverUrl } : {}),
    };

    const [updated] = await tx
      .update(news)
      .set(updateData)
      .where(eq(news.id, id))
      .returning();

    if (!updated) throw new Error("News not found");

    if (data.title && data.title !== current.title) {
      const [currentSlug] = await tx
        .select({ slug: newsSlug.slug })
        .from(newsSlug)
        .where(and(eq(newsSlug.newsId, id), eq(newsSlug.isCurrent, true)));

      const baseSlug = slugify(data.title);
      if (!currentSlug || currentSlug.slug !== baseSlug) {
        const slugValue = await buildUniqueSlug(tx, data.title);

        await tx
          .update(newsSlug)
          .set({ isCurrent: false })
          .where(and(eq(newsSlug.newsId, id), eq(newsSlug.isCurrent, true)));

        await tx.insert(newsSlug).values({
          newsId: id,
          slug: slugValue,
          isCurrent: true,
        });
      }
    }

    if (data.tags) {
      const tagIds = normalizeTagIds(data.tags);
      await ensureTagsExist(tx, tagIds);

      await tx.delete(newsTags).where(eq(newsTags.newsId, id));
      if (tagIds.length) {
        await tx.insert(newsTags).values(
          tagIds.map((tagId) => ({
            newsId: id,
            tagId,
          }))
        );
      }
    }

    return {
      updated,
      previousCoverUrl: current.coverUrl,
      shouldDeleteCover,
    };
  });

  if (result.shouldDeleteCover && result.previousCoverUrl) {
    await deleteObject({ key: result.previousCoverUrl });
  }

  return result.updated;
}

export async function deleteNewsData(id: number) {
  return await newsService.deleteById(id);
}
