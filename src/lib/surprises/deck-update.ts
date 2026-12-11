import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media, surprises } from "../../db/schema.ts";
import { mediaRefs } from "../deck/validate.ts";
import { MSG_MEDIA_MISSING } from "../media/messages.ts";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import { parseNewDeckSurprise } from "./deck-service.ts";
import { MSG_NOT_FOUND } from "./drawing.ts";

// Saving changes to a surprise that was made in the slide editor. The QR stays the same: the same token, the same drawing.
// What changes is what it opens, and every edit starts the count again (views used and devices seen are cleared),
// because the surprise a friend already opened is no longer the one that is saved.

export const MSG_NOT_EDITABLE = "This surprise was made with the old form and cannot be edited here.";

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

type Group = { kind: "image" | "video"; ids: string[] };

/**
 * The owner always comes from the session. The whole change is ONE atomic batch:
 *  1. new files are claimed (only if every file the deck uses is this owner's, of the right kind, and either unused or
 *     already this surprise's - otherwise nothing is claimed),
 *  2. the surprise is updated and its views start again (only if every file in the deck now belongs to it),
 *  3. its devices are cleared (only if step 2 changed the surprise),
 *  4. files the deck no longer uses are released (only if the surprise now holds exactly this deck).
 * So a refused save changes nothing at all, and two saves racing for the same file cannot both win.
 * Returns the ids of released files: they are no longer part of any surprise and should be removed from storage.
 */
export async function updateDeckSurprise(
  db: Db,
  ownerId: string,
  surpriseId: unknown,
  input: unknown,
): Promise<Result<{ id: string; released: string[] }>> {
  if (typeof surpriseId !== "string" || surpriseId.length === 0 || surpriseId.length > 64) return fail(MSG_NOT_FOUND);
  const parsed = parseNewDeckSurprise(input);
  if (!parsed.ok) return parsed;

  const own = await db
    .select({ content: surprises.content })
    .from(surprises)
    .where(and(eq(surprises.id, surpriseId), eq(surprises.ownerId, ownerId)))
    .limit(1);
  if (own.length === 0) return fail(MSG_NOT_FOUND);
  if (own[0].content === null) return fail(MSG_NOT_EDITABLE);

  const refs = mediaRefs(parsed.value.deck);
  const groups: Group[] = [];
  if (refs.imageIds.length > 0) groups.push({ kind: "image", ids: refs.imageIds });
  if (refs.videoIds.length > 0) groups.push({ kind: "video", ids: refs.videoIds });
  const allIds = groups.flatMap((g) => g.ids);
  const content = JSON.stringify(parsed.value.deck);

  const usable = groups
    .map((g) => `(SELECT count(*) FROM media WHERE owner_id = ? AND kind = ? AND id IN (${placeholders(g.ids.length)}) AND (surprise_id IS NULL OR surprise_id = ?)) = ?`)
    .join(" AND ");
  const usableArgs = groups.flatMap((g) => [ownerId, g.kind, ...g.ids, surpriseId, g.ids.length]);
  const held = groups
    .map((g) => `(SELECT count(*) FROM media WHERE owner_id = ? AND kind = ? AND surprise_id = ? AND id IN (${placeholders(g.ids.length)})) = ?`)
    .join(" AND ");
  const heldArgs = groups.flatMap((g) => [ownerId, g.kind, surpriseId, ...g.ids, g.ids.length]);

  // What the surprise holds now, so the files that are dropped can be named afterwards.
  const before = await db.select({ id: media.id }).from(media).where(and(eq(media.surpriseId, surpriseId), eq(media.ownerId, ownerId)));
  const keep = new Set(allIds);
  const released = before.map((r) => r.id).filter((id) => !keep.has(id));

  const statements: { sql: string; args: (string | number)[] }[] = [];
  if (groups.length > 0) {
    statements.push({
      sql: `UPDATE media SET surprise_id = ?
            WHERE owner_id = ? AND surprise_id IS NULL AND id IN (${placeholders(allIds.length)})
              AND EXISTS (SELECT 1 FROM surprises WHERE id = ? AND owner_id = ?)
              AND ${usable}`,
      args: [surpriseId, ownerId, ...allIds, surpriseId, ownerId, ...usableArgs],
    });
  }
  const updateAt = statements.length;
  statements.push({
    sql: `UPDATE surprises
          SET title = ?, content = ?, max_scans = ?, max_viewers = ?, max_scans_per_device = ?, allow_download = ?, scans_used = 0
          WHERE id = ? AND owner_id = ? AND content IS NOT NULL${groups.length > 0 ? ` AND ${held}` : ""}`,
    args: [
      parsed.value.title,
      content,
      parsed.value.maxScans,
      parsed.value.maxViewers,
      parsed.value.maxScansPerDevice,
      parsed.value.allowDownload ? 1 : 0,
      surpriseId,
      ownerId,
      ...heldArgs,
    ],
  });
  // Must stay directly after the update: changes() is what that update did.
  statements.push({ sql: `DELETE FROM viewers WHERE surprise_id = ? AND changes() > 0`, args: [surpriseId] });
  statements.push({
    sql: `UPDATE media SET surprise_id = NULL
          WHERE surprise_id = ? AND owner_id = ?${allIds.length > 0 ? ` AND id NOT IN (${placeholders(allIds.length)})` : ""}
            AND EXISTS (SELECT 1 FROM surprises WHERE id = ? AND owner_id = ? AND content = ?)`,
    args: [surpriseId, ownerId, ...allIds, surpriseId, ownerId, content],
  });

  const results = await db.$client.batch(statements, "write");
  if (results[updateAt].rowsAffected !== 1) {
    const still = await db.select({ id: surprises.id }).from(surprises).where(and(eq(surprises.id, surpriseId), eq(surprises.ownerId, ownerId))).limit(1);
    return fail(still.length === 0 ? MSG_NOT_FOUND : MSG_MEDIA_MISSING);
  }
  return ok({ id: surpriseId, released });
}
