import { and, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { sessions, users } from "../../db/schema.ts";
import { hashToken, isSessionToken, newSessionToken } from "./tokens.ts";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** What the rest of the app may know about the logged-in user (no password hash). */
export type SessionUser = { id: string; email: string };

/** Stores only the token's hash. The raw token is returned once, for the cookie. */
export async function createSession(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const { token, tokenHash } = newSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({ tokenHash, userId, expiresAt });
  return { token, expiresAt };
}

/**
 * Resolves a raw cookie value to a user, or null. Never throws on bad input.
 * Without an explicit `now`, expiry is checked against the database clock: reading the
 * JS clock (new Date()) during render is rejected under Next.js Cache Components.
 */
export async function getSessionUser(
  db: Db,
  token: unknown,
  now?: Date,
): Promise<SessionUser | null> {
  if (!isSessionToken(token)) return null;
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now ?? sql`(unixepoch())`)))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteSession(db: Db, token: unknown): Promise<void> {
  if (!isSessionToken(token)) return;
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}
