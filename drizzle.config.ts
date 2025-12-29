import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/modules/**/models/**/*.ts",
  out: "./src/database/drizzle",

  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});