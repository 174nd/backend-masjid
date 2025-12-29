import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "./models/user.model";

const baseInsertSchema = createInsertSchema(users, {
  email: (schema) => schema.email({ message: "Email must be valid" }),
  username: (schema) => schema.min(3, { message: "Username must be at least 3 characters" }),
  password: (schema) => schema.min(6, { message: "Password must be at least 6 characters" }),
});

export const selectUsersSchema = createSelectSchema(users);

const baseBodySchema = baseInsertSchema;

export const insertUserSchema = z.object({
  body: baseBodySchema,
});

export const updateUserSchema = z.object({
  params: z.object({
    id: z.coerce.number().int("ID harus bilangan bulat").positive("ID harus angka positif").min(1, "ID tidak valid"),
  }),
  body: baseInsertSchema.omit({
    createdAt: true,
  }),
});

