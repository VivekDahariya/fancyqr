import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media } from "../../db/schema.ts";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import { isValidKey, type Storage } from "../storage/types.ts";
import { MEDIA_LIMITS, mediaKindFor, type MediaKind } from "./config.ts";

export const MSG_BAD_TYPE = "That file type is not supported. Use JPEG, PNG or WebP images, or MP4 or WebM videos.";
export const MSG_IMAGE_TOO_BIG = `Images can be at most ${MEDIA_LIMITS.imageBytes / 1024 / 1024} MB.`;
export const MSG_VIDEO_TOO_BIG = `Videos can be at most ${MEDIA_LIMITS.videoBytes / 1024 / 1024} MB.`;
export const MSG_EMPTY_FILE = "That file is empty.";
export const MSG_NO_SPACE = `Your account has no room for this file (${MEDIA_LIMITS.accountBytes / 1024 / 1024} MB in total).`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type MediaRow = {
  id: string;
  ownerId: string;
  surpriseId: string | null;
  kind: MediaKind;
  mime: string;
  bytes: number;
  storageKey: string;
};

const columns = {
  id: media.id,
  ownerId: media.ownerId,
  surpriseId: media.surpriseId,
  kind: media.kind,
  mime: media.mime,
  bytes: media.bytes,
  storageKey: media.storageKey,
};

/**
 * Records an uploaded file for its owner, if it fits: right type, right size, and room left in the
 * account. The room check and the insert are ONE statement, so two uploads at the same moment can
 * never both squeeze past the limit. The caller writes the file to storage under storageKey, and
 * removes this row if that write fails.
 */
export async function registerMedia(
  db: Db,
  ownerId: string,
  input: { id: unknown; mime: unknown; bytes: unknown; storageKey: unknown },
): Promise<Result<MediaRow>> {
  const kind = mediaKindFor(input.mime);
  if (kind === null) return fail(MSG_BAD_TYPE);
  const { id, bytes, storageKey } = input;
  if (typeof id !== "string" || !UUID.test(id) || !isValidKey(storageKey)) return fail("Invalid file.");
  if (typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 1) return fail(MSG_EMPTY_FILE);
  if (kind === "image" && bytes > MEDIA_LIMITS.imageBytes) return fail(MSG_IMAGE_TOO_BIG);
  if (kind === "video" && bytes > MEDIA_LIMITS.videoBytes) return fail(MSG_VIDEO_TOO_BIG);

  const res = await db.$client.execute({
    sql: `INSERT INTO media (id, owner_id, surprise_id, kind, mime, bytes, storage_key)
          SELECT ?, ?, NULL, ?, ?, ?, ?
          WHERE (SELECT COALESCE(SUM(bytes), 0) FROM media WHERE owner_id = ?) + ? <= ?`,
    args: [id, ownerId, kind, input.mime as string, bytes, storageKey, ownerId, bytes, MEDIA_LIMITS.accountBytes],
  });
  if (res.rowsAffected === 0) return fail(MSG_NO_SPACE);
  return ok({ id, ownerId, surpriseId: null, kind, mime: input.mime as string, bytes, storageKey });
}

/** A file, only if it belongs to this owner. */
export async function getOwnedMedia(db: Db, ownerId: string, id: string): Promise<MediaRow | null> {
  const rows = await db.select(columns).from(media).where(and(eq(media.id, id), eq(media.ownerId, ownerId))).limit(1);
  return rows[0] ?? null;
}

/** Total bytes this owner has uploaded. */
export async function ownerMediaBytes(db: Db, ownerId: string): Promise<number> {
  const rows = await db
    .select({ total: sql<number>`COALESCE(SUM(${media.bytes}), 0)` })
    .from(media)
    .where(eq(media.ownerId, ownerId));
  return Number(rows[0]?.total ?? 0);
}

/**
 * Deletes one of the owner's files: the stored file first, then its row. If removing the file fails
 * the row stays, so the owner can simply try again; nothing is left pointing at a half-deleted file.
 * Returns false when the file is not the owner's (or does not exist).
 */
export async function deleteOwnedMedia(db: Db, storage: Storage, ownerId: string, id: string): Promise<boolean> {
  const row = await getOwnedMedia(db, ownerId, id);
  if (!row) return false;
  await storage.remove(row.storageKey);
  await db.delete(media).where(and(eq(media.id, id), eq(media.ownerId, ownerId)));
  return true;
}
