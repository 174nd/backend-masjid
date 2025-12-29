import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const queryClient = new Pool({
  connectionString: process.env.DATABASE_URL!,
});
export const db = drizzle({ client: queryClient });
export async function checkConnection(): Promise<void> {
  try {
    const res = await queryClient.query<{ "?column?": number }>("SELECT 1");
    if (res.rows[0]["?column?"] !== 1) {
      throw new Error("Unexpected response");
    }
    // console.log("✅ Database connected");
  } catch (err) {
    console.error("❌ Gagal connect DB:", err);
    process.exit(1);
  }
}
export type DbTx = Parameters<typeof db.transaction>[0] extends (tx: infer T) => Promise<unknown> ? T : never;