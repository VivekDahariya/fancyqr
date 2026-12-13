import "server-only";
import { createDb, type Db } from "./client.ts";
import { rememberUnlessItFails, type Slot } from "./memo.ts";

const LOCAL_URL = "file:./data/fancyqr.db";
const globalForDb = globalThis as unknown as { __fancyqrDbSlot?: Slot<Db> };

/** One shared connection per server process (cached on globalThis so dev HMR does not leak connections). A failed first attempt is not kept. */
export function getDb(): Promise<Db> {
  const slot = (globalForDb.__fancyqrDbSlot ??= {});
  return rememberUnlessItFails(slot, () => {
    const url = process.env.DATABASE_URL;
    if (!url && process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL must be set in production");
    }
    return createDb(url ?? LOCAL_URL, process.env.DATABASE_AUTH_TOKEN).then((r) => r.db);
  });
}
