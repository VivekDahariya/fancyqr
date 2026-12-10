import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media } from "../../db/schema.ts";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import type { Storage } from "../storage/types.ts";
import { sweepUnusedMedia } from "./cleanup.ts";
import { processImage } from "./image.ts";
import { MSG_STORE_FAILED } from "./messages.ts";
import { registerMedia } from "./service.ts";
import { IMAGE_EXTENSION } from "./sniff.ts";

export type UploadedImage = { id: string; kind: "image"; mime: string; bytes: number; width: number; height: number };

/** Files uploaded but never used by a saved surprise are removed after this long. */
export const UNUSED_UPLOAD_MAX_AGE_SEC = 24 * 60 * 60;

/**
 * Stores a picture for its owner: checked by its real bytes, re-encoded without metadata, counted against
 * the account's space in one atomic step, then written to storage. If the write fails the row is removed
 * again, so no row ever points at a file that is not there. Uploads that were never used are cleaned up first.
 */
export async function uploadImage(db: Db, storage: Storage, ownerId: string, input: Uint8Array, nowSec: number = Math.floor(Date.now() / 1000)): Promise<Result<UploadedImage>> {
  const processed = await processImage(input);
  if (!processed.ok) return processed;
  const img = processed.value;

  // Best effort: a failed clean-up must never block an upload.
  try {
    await sweepUnusedMedia(db, storage, ownerId, nowSec - UNUSED_UPLOAD_MAX_AGE_SEC);
  } catch {
    /* the next upload tries again */
  }

  const id = randomUUID();
  const storageKey = `${id}.${IMAGE_EXTENSION[img.format]}`;
  const registered = await registerMedia(db, ownerId, { id, mime: img.mime, bytes: img.data.length, storageKey });
  if (!registered.ok) return registered;
  try {
    await storage.put(storageKey, img.data);
  } catch {
    await db.delete(media).where(and(eq(media.id, id), eq(media.ownerId, ownerId)));
    return fail(MSG_STORE_FAILED);
  }
  return ok({ id, kind: "image", mime: img.mime, bytes: img.data.length, width: img.width, height: img.height });
}
