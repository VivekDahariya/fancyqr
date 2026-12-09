import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema.ts";

// drizzle() returns the database object together with the raw libsql client as $client.
// Keep both in the type: viewSurprise needs the raw client for its atomic batch.
export type Db = LibSQLDatabase<typeof schema> & { $client: Client };

export async function createDb(
  url: string,
  authToken?: string,
): Promise<{ db: Db; client: Client }> {
  const client = createClient({ url, authToken });
  // SQLite only enforces foreign keys (and ON DELETE CASCADE) when enabled per connection.
  await client.execute("PRAGMA foreign_keys = ON");
  return { db: drizzle(client, { schema }), client };
}
