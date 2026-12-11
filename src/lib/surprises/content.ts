import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { surprises } from "../../db/schema.ts";
import { isShareToken } from "../auth/tokens.ts";
import type { Deck } from "../deck/types.ts";
import { parseDeckJson } from "../deck/validate.ts";

/**
 * The deck of a surprise that has just been opened, or null when it has none: the surprise predates
 * decks, was revoked or replaced in the meantime, or its stored content does not pass the strict
 * validator (it is never shown unchecked). Null makes the viewer fall back to the plain title and text.
 * This runs only AFTER viewSurprise has admitted the viewer; it never decides who may see anything.
 */
export async function loadDeckForView(db: Db, shareToken: unknown): Promise<Deck | null> {
  return (await loadViewContent(db, shareToken))?.deck ?? null;
}

/**
 * Like loadDeckForView, and also says which surprise it is, so the viewer can be given the ticket for
 * that surprise's pictures. null when the token matches no open surprise.
 */
export async function loadViewContent(db: Db, shareToken: unknown): Promise<{ id: string; deck: Deck | null } | null> {
  if (!isShareToken(shareToken)) return null;
  const rows = await db
    .select({ id: surprises.id, content: surprises.content })
    .from(surprises)
    .where(and(eq(surprises.shareToken, shareToken), eq(surprises.revoked, false)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.content === null || row.content === undefined) return { id: row.id, deck: null };
  const parsed = parseDeckJson(row.content);
  return { id: row.id, deck: parsed.ok ? parsed.value : null };
}
