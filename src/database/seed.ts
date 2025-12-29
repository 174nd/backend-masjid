import { db } from "@/config/database";
import { getTableName, sql } from "drizzle-orm";
import type { AnyPgTable } from "drizzle-orm/pg-core";
import { hash } from "@/utils/hash";
import { users } from "@/modules/user/models/user.model";
import { tags } from "@/modules/news/models/tag.model";
import { financeCategories } from "@/modules/finance/models/financeCategory.model";
import { news } from "@/modules/news/models/news.model";
import { newsTags } from "@/modules/news/models/newsTag.model";
import { newsSlug } from "@/modules/news/models/newsSlug.model"; import { finances } from "@/modules/finance/models/finance.model";
import { financeMonthly } from "@/modules/finance/models/financeMonthly.model"; function defineSeed<TTable extends AnyPgTable>(table: TTable, values: Array<TTable["$inferInsert"]>) {
  return { table, values };
}

async function main() {
  const tagNames = ["Yayasan", "Pengurus", "TPQ", "Donasi"];
  const newsValues = tagNames.flatMap((tag) =>
    Array.from({ length: 15 }, (_, i) => ({
      coverUrl: `/news/cover/249023e6-5bdd-4c39-baa4-e206c5cdce2b.png`,
      title: `${tag} - Mock News #${i + 1}`,
      description: `${tag} contoh deskripsi ${i + 1}`,
      content: `${tag} mock content ${i + 1}. Lorem ipsum dolor sit amet, consectetur adipiscing elit.`,
      userId: 1,
      isPinned: i === 0,
    }))
  );

  // Precompute news_tag associations assuming IDs restart on truncate and insertion order:
  // tags: ids 1..N (in the order of tagNames)
  // news: ids 1..(N*15) where 15 news items per tag are inserted in the same tag order
  const newsTagValues = tagNames.flatMap((_, tIndex) =>
    Array.from({ length: 15 }, (_, i) => ({
      newsId: tIndex * 15 + (i + 1),
      tagId: tIndex + 1,
    }))
  );

  // Precompute news_slug entries (one slug per news item). Use simple deterministic slugs derived from tag and index.
  const newsSlugValues = tagNames.flatMap((tag, tIndex) =>
    Array.from({ length: 15 }, (_, i) => {
      const newsId = tIndex * 15 + (i + 1);
      const slug = `${tag.toLowerCase().replace(/\s+/g, "-")}-mock-news-${i + 1}`;
      return { newsId, slug, isCurrent: true };
    })
  );

  // Generate finance entries: last 6 months, 30 entries per month (total 180)
  const categoryNames = ["Pengumuman", "Kegiatan", "Kajian", "Donasi"];
  const monthsForFinance = Array.from({ length: 6 }, (_, idx) => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() - idx, 1);
  });

  const financeValues = monthsForFinance.flatMap((monthDate, mIndex) =>
    Array.from({ length: 50 }, (_, i) => {
      const day = (i % 28) + 1; // keep days within month
      const transactionDate = new Date(monthDate.getFullYear(), monthDate.getMonth(), day);
      const categoryId = (i % categoryNames.length) + 1;
      // More 'Out' than 'In' to simulate expenses: every 3rd is 'In'
      const transactionType = i % 3 === 0 ? "In" : "Out";
      const amount = ((i % 10) + 1) * 10000 * categoryId; // varying amount
      return {
        transactionDate,
        transactionType,
        ref: `TX-${transactionDate.getFullYear()}${String(transactionDate.getMonth() + 1).padStart(2, "0")}-${categoryId}-${i + 1}`,
        categoryId,
        description: `${categoryNames[categoryId - 1]} transaksi ${i + 1} (${transactionDate.toISOString().slice(0, 10)})`,
        amount,
        userId: 1,
      };
    })
  );

  // Compute monthly aggregates for financeMonthly
  const monthlyMap = new Map();
  for (const f of financeValues) {
    const d = new Date(f.transactionDate);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const key = `${year}-${month}`;
    const entry = monthlyMap.get(key) || { year, month, totalIn: 0, totalOut: 0 };
    if (f.transactionType === "In") entry.totalIn += f.amount;
    else entry.totalOut += f.amount;
    monthlyMap.set(key, entry);
  }
  // Sort months chronologically and compute cumulative balance
  const months = Array.from(monthlyMap.values()).sort((a: any, b: any) =>
    a.year === b.year ? a.month - b.month : a.year - b.year
  );
  let cumulative = 0;
  const financeMonthlyValues = months.map((e: any) => {
    cumulative += (e.totalIn - e.totalOut);
    return {
      year: e.year,
      month: e.month,
      balance: cumulative,
      totalIn: e.totalIn,
      totalOut: e.totalOut,
    };
  });

  const data = [
    defineSeed(users, [
      {
        name: "Admin",
        username: "admin",
        email: "admin@example.com",
        password: await hash("admin123"),
        isActive: true,
      },
    ]),
    defineSeed(financeCategories, [
      { name: "Pengumuman" },
      { name: "Kegiatan" },
      { name: "Kajian" },
      { name: "Donasi" },
    ]),
    defineSeed(finances, financeValues),
    defineSeed(financeMonthly, financeMonthlyValues),
    defineSeed(tags, [
      { name: "Yayasan" },
      { name: "Pengurus" },
      { name: "TPQ" },
      { name: "Donasi" },
    ]),
    defineSeed(news, newsValues),
    defineSeed(newsTags, newsTagValues),
    defineSeed(newsSlug, newsSlugValues),
  ];

  try {
    for (const { table, values } of data) {
      const tableName = getTableName(table);
      console.log(`🌱 Seeding ${tableName}...`);

      await db.execute(sql.raw(`TRUNCATE TABLE public."${tableName}" RESTART IDENTITY CASCADE`));
      if (values.length) await db.insert(table).values(values);
    }

    console.log("✅ Seeding completed successfully!");
    process.exit(0);
  } catch (error) {
    console.error("❌ Seeding failed:", error);
    process.exit(1);
  }
}

main();
