import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { surprises, viewers } from "../../db/schema.ts";
import type { Deck } from "../deck/types.ts";
import { parseDeckJson } from "../deck/validate.ts";

export type OwnedDeck =
  | {
      status: "ok";
      id: string;
      title: string;
      maxScans: number;
      maxViewers: number;
      maxScansPerDevice: number;
      allowDownload: boolean;
      scansUsed: number;
      viewersUsed: number;
      revoked: boolean;
      deck: Deck;
    }
  | { status: "not_editable" };

/**
 * What the editor needs to open one of the owner's surprises. null for a missing id AND for someone else's id
 * (callers answer 404, never 403). A surprise without a deck (made with the old form) or whose stored deck no
 * longer passes the strict validator is "not_editable": it is never handed to the editor unchecked.
 * The share token and the drawing are not returned: editing never needs them.
 */
export async function getOwnedDeck(db: Db, ownerId: string, id: string): Promise<OwnedDeck | null> {
  const rows = await db
    .select({
      id: surprises.id,
      title: surprises.title,
      content: surprises.content,
      maxScans: surprises.maxScans,
      maxViewers: surprises.maxViewers,
      maxScansPerDevice: surprises.maxScansPerDevice,
      allowDownload: surprises.allowDownload,
      scansUsed: surprises.scansUsed,
      revoked: surprises.revoked,
      viewersUsed: sql<number>`(select count(*) from ${viewers} where ${viewers.surpriseId} = ${surprises.id})`.mapWith(Number),
    })
    .from(surprises)
    .where(and(eq(surprises.id, id), eq(surprises.ownerId, ownerId)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.content === null) return { status: "not_editable" };
  const parsed = parseDeckJson(row.content);
  if (!parsed.ok) return { status: "not_editable" };
  return {
    status: "ok",
    id: row.id,
    title: row.title,
    maxScans: row.maxScans,
    maxViewers: row.maxViewers,
    maxScansPerDevice: row.maxScansPerDevice,
    allowDownload: row.allowDownload,
    scansUsed: row.scansUsed,
    viewersUsed: row.viewersUsed,
    revoked: row.revoked,
    deck: parsed.value,
  };
}
