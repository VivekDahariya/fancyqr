import "server-only";
import { createDb, type Db } from "./client.ts";

const LOCAL_URL = "file:./data/fancyqr.db";
const globalForDb = globalThis as unknown as { __fancyqrDb?: Promise<Db> };

/** One shared connection per server process (cached on globalThis so dev HMR does not leak connections). */
export function getDb(): Promise<Db> {
  if (!globalForDb.__fancyqrDb) {
    const url = process.env.DATABASE_URL;
    if (!url && process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL must be set in production");
    }
    globalForDb.__fancyqrDb = createDb(
      url ?? LOCAL_URL,
      process.env.DATABASE_AUTH_TOKEN,
    ).then((r) => r.db);
  }
  return globalForDb.__fancyqrDb;
}
