import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb, type Db } from "./client.ts";

/** A fresh, fully migrated temporary database for tests. Call cleanup() when done. */
export async function createTestDb(): Promise<{
  db: Db;
  cleanup: () => Promise<void>;
}> {
  const dir = await mkdtemp(join(tmpdir(), "fancyqr-db-"));
  const { db, client } = await createDb(`file:${join(dir, "test.db")}`);
  await migrate(db, { migrationsFolder: "./drizzle" });
  return {
    db,
    cleanup: async () => {
      client.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
