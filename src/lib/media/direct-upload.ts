import { randomUUID } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media, uploadIntents } from "../../db/schema.ts";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import type { Storage } from "../storage/types.ts";
import { sweepUnusedMedia } from "./cleanup.ts";
import { MEDIA_LIMITS, type MediaKind } from "./config.ts";
import { processImage } from "./image.ts";
import { MSG_EMPTY_FILE, MSG_IMAGE_TOO_BIG, MSG_STORE_FAILED } from "./messages.ts";
import { MSG_NO_SPACE, MSG_VIDEO_TOO_BIG, registerMedia } from "./service.ts";
import { IMAGE_EXTENSION } from "./sniff.ts";
import { UNUSED_UPLOAD_MAX_AGE_SEC, type UploadedImage } from "./upload.ts";
import type { UploadedVideo } from "./video-upload.ts";
import { VIDEO_EXTENSION, processVideo } from "./video.ts";

// Direct uploads: the browser sends a big file straight to storage instead of through this server (a host like
// Vercel refuses request bodies over about 4.5 MB). Three steps:
//   1. start:  the server reserves room for the file in the owner's space and hands out a signed address that accepts
//              exactly one upload (this size, to a staging key that nobody can read);
//   2. the browser PUTs the file to that address;
//   3. finish: the server reads the staged file back and judges it exactly as an upload through the server is judged
//              (real bytes, pictures re-encoded, videos cleaned, account space counted), stores the result under its
//              final key, and deletes the staged file. Nothing the browser sent is ever stored or served as it came.

/** How long an unfinished upload keeps its room reserved (and may still be finished). */
export const INTENT_TTL_SEC = 60 * 60;
/** How long the signed address works. A long upload may still finish after this; it only has to start in time. */
export const PRESIGN_SEC = 15 * 60;
/** Unfinished uploads one account may have at once. */
export const MAX_PENDING_UPLOADS = 10;
/** The staged file is stored as plain bytes whatever the browser claims it is: nothing is ever served from there. */
export const STAGING_CONTENT_TYPE = "application/octet-stream";

export const MSG_NOT_DIRECT = "Direct uploads are not available here.";
export const MSG_BAD_START = "Invalid upload.";
export const MSG_TOO_MANY_PENDING = "Too many uploads are in progress. Wait a moment and try again.";
export const MSG_UPLOAD_GONE = "This upload is no longer available. Please choose the file again.";
export const MSG_UPLOAD_INCOMPLETE = "The file did not arrive in full. Please try again.";
export const MSG_FINISH_FAILED = "The upload could not be finished. Please try again.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const nowSeconds = () => Math.floor(Date.now() / 1000);

export type StartedUpload = { uploadId: string; url: string; method: "PUT"; headers: Record<string, string> };

/** True when this storage can take files straight from a browser. */
export function canUploadDirectly(storage: Storage): boolean {
  return typeof storage.presignUpload === "function";
}

/**
 * Removes the owner's unfinished uploads that have expired: the staged file first, then the reservation. A file
 * that cannot be removed keeps its reservation row, so the next sweep tries again. Returns how many were cleared.
 */
export async function sweepExpiredUploads(db: Db, storage: Storage, ownerId: string, nowSec: number): Promise<number> {
  const rows = await db
    .select({ id: uploadIntents.id, key: uploadIntents.stagingKey })
    .from(uploadIntents)
    .where(and(eq(uploadIntents.ownerId, ownerId), lte(uploadIntents.createdAt, new Date((nowSec - INTENT_TTL_SEC) * 1000))));
  let cleared = 0;
  for (const r of rows) {
    try {
      await storage.remove(r.key);
    } catch {
      continue;
    }
    await db.delete(uploadIntents).where(and(eq(uploadIntents.id, r.id), eq(uploadIntents.ownerId, ownerId)));
    cleared++;
  }
  return cleared;
}

/**
 * A short description of why storage failed, for the server log only (the person never sees it). It names the
 * error, its machine code and the underlying cause, and nothing else: no address (those carry a signature), no
 * key, no stack. Cut to 300 characters.
 */
export function whyStorageFailed(e: unknown): string {
  if (!(e instanceof Error)) return "unknown error";
  const cause = (e as { cause?: unknown }).cause;
  const parts: string[] = [e.message];
  if (cause instanceof Error) {
    const code = (cause as { code?: unknown }).code;
    if (typeof code === "string") parts.push(code);
    parts.push(cause.message);
  }
  return parts.filter((p) => p.length > 0).join(" | ").slice(0, 300);
}

/** Why a start of this size and kind is not worth a reservation, or null. */
function checkStart(kind: unknown, size: unknown): string | null {
  if (kind !== "image" && kind !== "video") return MSG_BAD_START;
  if (typeof size !== "number" || !Number.isInteger(size)) return MSG_BAD_START;
  if (size < 1) return MSG_EMPTY_FILE;
  if (kind === "image" && size > MEDIA_LIMITS.imageBytes) return MSG_IMAGE_TOO_BIG;
  if (kind === "video" && size > MEDIA_LIMITS.videoBytes) return MSG_VIDEO_TOO_BIG;
  return null;
}

/**
 * Step 1. Reserves room for a file of exactly `size` bytes and returns the signed address to send it to. The room
 * check (media plus unexpired reservations, and how many reservations) and the insert are ONE statement, so uploads
 * started at the same moment can never get past the account limit together.
 */
export async function startDirectUpload(
  db: Db,
  storage: Storage,
  ownerId: string,
  input: { kind: unknown; size: unknown },
  nowSec: number = nowSeconds(),
): Promise<Result<StartedUpload>> {
  if (!storage.presignUpload) return fail(MSG_NOT_DIRECT);
  const problem = checkStart(input.kind, input.size);
  if (problem) return fail(problem);
  const kind = input.kind as MediaKind;
  const size = input.size as number;

  // Best effort: a failed clean-up must never block an upload.
  try {
    await sweepExpiredUploads(db, storage, ownerId, nowSec);
    await sweepUnusedMedia(db, storage, ownerId, nowSec - UNUSED_UPLOAD_MAX_AGE_SEC);
  } catch {
    /* the next upload tries again */
  }

  const id = randomUUID();
  const stagingKey = `up-${id}`;
  const cutoff = nowSec - INTENT_TTL_SEC;
  const res = await db.$client.execute({
    sql: `INSERT INTO upload_intents (id, owner_id, kind, bytes, staging_key, created_at)
          SELECT ?, ?, ?, ?, ?, ?
          WHERE (SELECT COALESCE(SUM(bytes), 0) FROM media WHERE owner_id = ?)
              + (SELECT COALESCE(SUM(bytes), 0) FROM upload_intents WHERE owner_id = ? AND created_at > ?)
              + ? <= ?
            AND (SELECT COUNT(*) FROM upload_intents WHERE owner_id = ? AND created_at > ?) < ?`,
    args: [id, ownerId, kind, size, stagingKey, nowSec, ownerId, ownerId, cutoff, size, MEDIA_LIMITS.accountBytes, ownerId, cutoff, MAX_PENDING_UPLOADS],
  });
  if (res.rowsAffected === 0) {
    const pending = await db.$client.execute({ sql: "SELECT COUNT(*) AS n FROM upload_intents WHERE owner_id = ? AND created_at > ?", args: [ownerId, cutoff] });
    return fail(Number(pending.rows[0]?.n ?? 0) >= MAX_PENDING_UPLOADS ? MSG_TOO_MANY_PENDING : MSG_NO_SPACE);
  }

  try {
    const target = await storage.presignUpload(stagingKey, { size, contentType: STAGING_CONTENT_TYPE, expiresSec: PRESIGN_SEC });
    return ok({ uploadId: id, url: target.url, method: target.method, headers: target.headers });
  } catch (e) {
    console.error("direct upload could not be prepared:", whyStorageFailed(e));
    await db.delete(uploadIntents).where(and(eq(uploadIntents.id, id), eq(uploadIntents.ownerId, ownerId)));
    return fail(MSG_STORE_FAILED);
  }
}

/** The whole staged file, or null unless it is exactly `size` bytes. */
async function readExactly(storage: Storage, key: string, size: number): Promise<Uint8Array | null> {
  const stream = await storage.read(key);
  if (!stream) return null;
  const out = new Uint8Array(size);
  let at = 0;
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > size) return null;
      out.set(value, at);
      at += value.length;
    }
  } finally {
    reader.releaseLock();
    await stream.cancel().catch(() => undefined);
  }
  return at === size ? out : null;
}

/**
 * Step 3. Judges and stores a file the browser has sent to its staging address. Only the owner can finish it, and only
 * once: the reservation is taken (deleted and returned in one statement) before anything else, so two finishes at the
 * same moment cannot both go on. Whatever happens, the staged file is removed afterwards.
 */
export async function finishDirectUpload(
  db: Db,
  storage: Storage,
  ownerId: string,
  uploadId: unknown,
  nowSec: number = nowSeconds(),
): Promise<Result<UploadedImage | UploadedVideo>> {
  if (typeof uploadId !== "string" || !UUID.test(uploadId)) return fail(MSG_UPLOAD_GONE);
  const claimed = await db.$client.execute({
    sql: "DELETE FROM upload_intents WHERE id = ? AND owner_id = ? RETURNING kind, bytes, staging_key, created_at",
    args: [uploadId, ownerId],
  });
  const row = claimed.rows[0];
  if (!row) return fail(MSG_UPLOAD_GONE);
  const kind = row.kind as MediaKind;
  const declared = Number(row.bytes);
  const stagingKey = String(row.staging_key);

  try {
    if (Number(row.created_at) <= nowSec - INTENT_TTL_SEC) return fail(MSG_UPLOAD_GONE);

    const staged = await storage.stat(stagingKey);
    if (!staged || staged.size !== declared) return fail(MSG_UPLOAD_INCOMPLETE);
    const bytes = await readExactly(storage, stagingKey, declared);
    if (!bytes) return fail(MSG_UPLOAD_INCOMPLETE);

    let data: Uint8Array;
    let mime: string;
    let extension: string;
    let extra: { width: number; height: number } | null = null;
    if (kind === "image") {
      const processed = await processImage(bytes);
      if (!processed.ok) return processed;
      ({ data, mime } = processed.value);
      extension = IMAGE_EXTENSION[processed.value.format];
      extra = { width: processed.value.width, height: processed.value.height };
    } else {
      const processed = processVideo(bytes);
      if (!processed.ok) return processed;
      ({ data, mime } = processed.value);
      extension = VIDEO_EXTENSION[processed.value.format];
    }

    const storageKey = `${uploadId}.${extension}`;
    const registered = await registerMedia(db, ownerId, { id: uploadId, mime, bytes: data.length, storageKey });
    if (!registered.ok) return registered;
    try {
      await storage.put(storageKey, data);
    } catch (e) {
      console.error("direct upload: the processed file could not be stored:", whyStorageFailed(e));
      await db.delete(media).where(and(eq(media.id, uploadId), eq(media.ownerId, ownerId)));
      return fail(MSG_STORE_FAILED);
    }
    if (extra) return ok({ id: uploadId, kind: "image", mime, bytes: data.length, width: extra.width, height: extra.height });
    return ok({ id: uploadId, kind: "video", mime, bytes: data.length });
  } catch (e) {
    console.error("direct upload could not be finished:", e instanceof Error ? e.message : "unknown error");
    return fail(MSG_FINISH_FAILED);
  } finally {
    try {
      await storage.remove(stagingKey);
    } catch {
      /* the storage's own expiry rule for staged files removes it later */
    }
  }
}

