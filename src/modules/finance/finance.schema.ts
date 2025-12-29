import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { finances } from "./models/finance.model";

const baseInsertSchema = createInsertSchema(finances, {}).omit({
  userId: true,
});

export const selectFinancesSchema = createSelectSchema(finances);

const baseBodySchema = baseInsertSchema;

export const insertFinanceSchema = z.object({
  body: baseBodySchema,
});

export const updateFinanceSchema = z.object({
  params: z.object({
    id: z.coerce.number().int("ID harus bilangan bulat").positive("ID harus angka positif").min(1, "ID tidak valid"),
  }),
  body: baseBodySchema.partial(),
});

const ymRegex = /^\d{4}-\d{2}$/;

export const financeMonthlyQuerySchema = z.object({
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
          code: z.ZodIssueCode.custom,
          path: ["month"],
          message: 'Jika "year" diisi maka "month" wajib diisi.',
        });
      }
      if (hasMonth && !hasYear) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["year"],
          message: 'Jika "month" diisi maka "year" wajib diisi.',
        });
      }

      // 2) year/month tidak boleh bareng with from/to
      if (usingYM && usingRange) {
        // tandai semua field yang konflik
        if (hasFrom) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["from"],
            message: '"from" tidak boleh digunakan jika "year/month" diisi.',
          });
        }
        if (hasTo) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["to"],
            message: '"to" tidak boleh digunakan jika "year/month" diisi.',
          });
        }
        if (hasYear) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["year"],
            message: '"year" tidak boleh digunakan jika "from/to" diisi.',
          });
        }
        if (hasMonth) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["month"],
            message: '"month" tidak boleh digunakan jika "from/to" diisi.',
          });
        }
      }

      // 3) Jika pakai range, from & to harus lengkap (opsional tapi direkomendasikan)
      if (usingRange) {
        if (hasFrom && !hasTo) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["to"],
            message: 'Jika "from" diisi maka "to" wajib diisi.',
          });
        }
        if (hasTo && !hasFrom) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["from"],
            message: 'Jika "to" diisi maka "from" wajib diisi.',
          });
        }

        // (Opsional) validasi urutan from <= to (lexicographic aman untuk YYYY-MM)
        if (hasFrom && hasTo && q.from! > q.to!) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["to"],
            message: '"to" harus lebih besar atau sama dengan "from".',
          });
        }
      }
    }),
});