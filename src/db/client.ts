import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema.ts";

// drizzle() returns the database object together with the raw libsql client as $client.
// Keep both in the type: viewSurprise needs the raw client for its atomic batch.
export type Db = LibSQLDatabase<typeof schema> & { $client: Client };

/** True for a database reached over the network (Turso), false for a local file. */
export function isRemoteUrl(url: string): boolean {
  return /^(libsql|https?|wss?):/i.test(url);
}

export async function createDb(
  url: string,
  authToken?: string,
): Promise<{ db: Db; client: Client }> {
  const client = createClient({ url, authToken });
  // SQLite only enforces foreign keys (and ON DELETE CASCADE) when enabled per connection. A local file is one
  // connection, so the setting sticks there. Over the network every statement opens its own short session, so the
  // setting could not stick, and the server already enforces foreign keys. Sending it there would only add a network
  // call to the one-time setup, and that call fails when the setup happens during a page prefetch on Vercel.
  if (!isRemoteUrl(url)) await client.execute("PRAGMA foreign_keys = ON");
  return { db: drizzle(client, { schema }), client };
}
