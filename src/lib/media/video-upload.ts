import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media } from "../../db/schema.ts";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import type { Storage } from "../storage/types.ts";
import { sweepUnusedMedia } from "./cleanup.ts";
import { MSG_STORE_FAILED } from "./messages.ts";
import { registerMedia } from "./service.ts";
import { UNUSED_UPLOAD_MAX_AGE_SEC } from "./upload.ts";
import { VIDEO_EXTENSION, processVideo } from "./video.ts";

export type UploadedVideo = { id: string; kind: "video"; mime: string; bytes: number };

/**
 * Stores a video for its owner: checked by its real bytes, personal details blanked, counted against the
 * account's space in one atomic step, then written to storage. If the write fails the row is removed again,
 * so no row ever points at a file that is not there. Uploads that were never used are cleaned up first.
 */
export async function uploadVideo(db: Db, storage: Storage, ownerId: string, input: Uint8Array, nowSec: number = Math.floor(Date.now() / 1000)): Promise<Result<UploadedVideo>> {
  const processed = processVideo(input);
  if (!processed.ok) return processed;
  const video = processed.value;

  // Best effort: a failed clean-up must never block an upload.
  try {
    await sweepUnusedMedia(db, storage, ownerId, nowSec - UNUSED_UPLOAD_MAX_AGE_SEC);
  } catch {
    /* the next upload tries again */
  }

  const id = randomUUID();
  const storageKey = `${id}.${VIDEO_EXTENSION[video.format]}`;
  const registered = await registerMedia(db, ownerId, { id, mime: video.mime, bytes: video.data.length, storageKey });
  if (!registered.ok) return registered;
  try {
    await storage.put(storageKey, video.data);
  } catch {
    await db.delete(media).where(and(eq(media.id, id), eq(media.ownerId, ownerId)));
    return fail(MSG_STORE_FAILED);
  }
  return ok({ id, kind: "video", mime: video.mime, bytes: video.data.length });
}
