import "server-only";
import { cache } from "react";
import { getDb } from "../../db/index.ts";
import { readSessionCookie } from "./cookies.ts";
import { getSessionUser, type SessionUser } from "./session.ts";

/**
 * The logged-in user for this request, or null.
 * Reads cookies, so with Cache Components it must be called inside a <Suspense> boundary.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = await readSessionCookie();
  if (!token) return null;
  return getSessionUser(await getDb(), token);
});
