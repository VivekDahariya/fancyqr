import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { surprises } from "../../db/schema.ts";

export type OwnedQr = {
  id: string;
  title: string;
  shareToken: string;
  /** The 4096-digit drawing, or null while the surprise has no QR yet. */
  drawing: string | null;
};

/**
 * What the owner's QR page needs to draw or re-download the QR. Owner-scoped like every owner
 * query: null for a missing id AND for someone else's id, so callers answer 404, never 403.
 * The token and drawing leave the server only through this function, only for the owner.
 */
export async function getOwnedQr(db: Db, ownerId: string, id: string): Promise<OwnedQr | null> {
  const rows = await db
    .select({
      id: surprises.id,
      title: surprises.title,
      shareToken: surprises.shareToken,
      drawing: surprises.drawing,
    })
    .from(surprises)
    .where(and(eq(surprises.id, id), eq(surprises.ownerId, ownerId)))
    .limit(1);
  return rows[0] ?? null;
}
