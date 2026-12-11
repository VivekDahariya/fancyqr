import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media, surprises } from "../../db/schema.ts";
import type { ViewableMediaRow } from "./viewer-media.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A file that a viewer may SAVE: it belongs to a surprise that is still open and whose maker allowed saving.
 * Like getViewableMedia it says nothing about WHO may fetch it - the caller must also check the viewer's ticket.
 * A surprise that does not allow saving, an unused upload, a revoked surprise and anything malformed all give null.
 */
export async function getDownloadableMedia(db: Db, id: string): Promise<ViewableMediaRow | null> {
  if (!UUID.test(id)) return null;
  const rows = await db
    .select({
      id: media.id,
      ownerId: media.ownerId,
      surpriseId: media.surpriseId,
      kind: media.kind,
      mime: media.mime,
      bytes: media.bytes,
      storageKey: media.storageKey,
    })
    .from(media)
    .innerJoin(surprises, eq(surprises.id, media.surpriseId))
    .where(and(eq(media.id, id), eq(surprises.revoked, false), eq(surprises.allowDownload, true)))
    .limit(1);
  const row = rows[0];
  if (!row || row.surpriseId === null) return null;
  return { ...row, surpriseId: row.surpriseId };
}
