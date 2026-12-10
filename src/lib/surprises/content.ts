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
  if (!isShareToken(shareToken)) return null;
  const rows = await db
    .select({ content: surprises.content })
    .from(surprises)
    .where(and(eq(surprises.shareToken, shareToken), eq(surprises.revoked, false)))
    .limit(1);
  const content = rows[0]?.content;
  if (content === null || content === undefined) return null;
  const parsed = parseDeckJson(content);
  return parsed.ok ? parsed.value : null;
}
