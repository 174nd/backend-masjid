import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { news } from "./models/news.model";

const baseInsertSchema = createInsertSchema(news, {});

export const selectNewssSchema = createSelectSchema(news);

const base64ImageDataUri = z
  .string()
  .regex(/^data:image\/[^;]+;base64,[A-Za-z0-9+/=\s]+$/, "Gambar harus berupa data URI base64");

const tagsSchema = z
  .array(z.coerce.number().int().positive())
  .min(1, "Tags minimal 1")
  .superRefine((items, ctx) => {
    const unique = new Set(items);
    if (unique.size !== items.length) {
      ctx.addIssue({
        code: "custom",
        message: "Tags tidak boleh duplikat",
      });
    }
  });

const baseBodySchema = z.object({
  title: baseInsertSchema.shape.title,
  description: baseInsertSchema.shape.description,
  content: baseInsertSchema.shape.content,
  coverDataUri: base64ImageDataUri,
  tags: tagsSchema,
});

export const insertNewsSchema = z.object({
  body: baseBodySchema,
});

export const updateNewsSchema = z.object({
  params: z.object({
    id: z.coerce.number().int("ID harus bilangan bulat").positive("ID harus angka positif").min(1, "ID tidak valid"),
  }),
  body: z
    .object({
      title: baseInsertSchema.shape.title.optional(),
      content: baseInsertSchema.shape.content.optional(),
      coverDataUri: base64ImageDataUri.optional(),
      tags: tagsSchema.optional(),
    })
    .superRefine((value, ctx) => {
      if (!value.title && !value.content && !value.coverDataUri && !value.tags) {
        ctx.addIssue({
          code: "custom",
          message: "Minimal isi salah satu field untuk update",
        });
      }
    }),
});

const ymRegex = /^\d{4}-\d{2}$/;

export const newsMonthlyQuerySchema = z.object({
  query: z
    .object({
      year: z.coerce.number().int().positive().optional(),
      month: z.coerce.number().int().min(1).max(12).optional(),
      from: z.string().regex(ymRegex, 'Format "from" harus YYYY-MM').optional(),
      to: z.string().regex(ymRegex, 'Format "to" harus YYYY-MM').optional(),
    })
    .superRefine((q, ctx) => {
      const hasYear = q.year !== undefined;
      const hasMonth = q.month !== undefined;
      const hasFrom = q.from !== undefined;
      const hasTo = q.to !== undefined;

      const usingYM = hasYear || hasMonth;
      const usingRange = hasFrom || hasTo;

      // 1) Jika year diisi, month wajib (dan sebaliknya)
      if (hasYear && !hasMonth) {
        ctx.addIssue({
          code: "custom",
          path: ["month"],
          message: 'Jika "year" diisi maka "month" wajib diisi.',
        });
      }
      if (hasMonth && !hasYear) {
        ctx.addIssue({
          code: "custom",
          path: ["year"],
          message: 'Jika "month" diisi maka "year" wajib diisi.',
        });
      }

      // 2) year/month tidak boleh bareng with from/to
      if (usingYM && usingRange) {
        // tandai semua field yang konflik
        if (hasFrom) {
          ctx.addIssue({
            code: "custom",
            path: ["from"],
            message: '"from" tidak boleh digunakan jika "year/month" diisi.',
          });
        }
        if (hasTo) {
          ctx.addIssue({
            code: "custom",
            path: ["to"],
            message: '"to" tidak boleh digunakan jika "year/month" diisi.',
          });
        }
        if (hasYear) {
          ctx.addIssue({
            code: "custom",
            path: ["year"],
            message: '"year" tidak boleh digunakan jika "from/to" diisi.',
          });
        }
        if (hasMonth) {
          ctx.addIssue({
            code: "custom",
            path: ["month"],
            message: '"month" tidak boleh digunakan jika "from/to" diisi.',
          });
        }
      }

      // 3) Jika pakai range, from & to harus lengkap (opsional tapi direkomendasikan)
      if (usingRange) {
        if (hasFrom && !hasTo) {
          ctx.addIssue({
            code: "custom",
            path: ["to"],
            message: 'Jika "from" diisi maka "to" wajib diisi.',
          });
        }
        if (hasTo && !hasFrom) {
          ctx.addIssue({
            code: "custom",
            path: ["from"],
            message: 'Jika "to" diisi maka "from" wajib diisi.',
          });
        }

        // (Opsional) validasi urutan from <= to (lexicographic aman untuk YYYY-MM)
        if (hasFrom && hasTo && q.from! > q.to!) {
          ctx.addIssue({
            code: "custom",
            path: ["to"],
            message: '"to" harus lebih besar atau sama dengan "from".',
          });
        }
      }
    }),
});
