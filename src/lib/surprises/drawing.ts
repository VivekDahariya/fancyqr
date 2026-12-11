import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { surprises } from "../../db/schema.ts";
import type { Result } from "../auth/validation.ts";

// A drawing is the 64x64 picture as 4096 digits, one per cell, row by row. 0-7 are palette colors
// (see src/lib/pixelqr/palette.ts). Stored as text so the owner can download the QR image again.
export const DRAWING_LENGTH = 4096;

export const MSG_TAKEN = "That drawing is already used. Try changing it a little bit.";
export const MSG_NOT_FOUND = "Surprise not found.";
export const MSG_HAS_QR = "This surprise already has a QR.";
export const MSG_BAD_DRAWING = "The drawing is not valid.";

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

/** Accepts exactly 4096 characters, each a digit 0-7. Returns the same string, never a modified copy. */
export function parseDrawing(input: unknown): Result<string> {
  if (typeof input !== "string" || input.length !== DRAWING_LENGTH) return fail(MSG_BAD_DRAWING);
  if (!/^[0-7]+$/.test(input)) return fail(MSG_BAD_DRAWING);
  return { ok: true, value: input };
}

/** sha256 (hex) of a drawing: the value the unique index is built on. Expects an already-parsed drawing. */
export function drawingDigest(drawing: string): string {
  return createHash("sha256").update(drawing, "utf8").digest("hex");
}

// Walks the error and its causes (drizzle wraps driver errors) looking for the unique-index failure.
export function isDigestConflict(err: unknown): boolean {
  let e: unknown = err;
  for (let depth = 0; depth < 5 && e; depth++) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("UNIQUE constraint failed") && msg.includes("surprises.drawing_digest")) return true;
    e = e instanceof Error ? (e as { cause?: unknown }).cause : undefined;
  }
  return false;
}

/** Advisory only: the unique index, not this check, is what guarantees a drawing is never shared. */
export async function isDrawingTaken(db: Db, input: unknown): Promise<Result<boolean>> {
  const parsed = parseDrawing(input);
  if (!parsed.ok) return parsed;
  const rows = await db
    .select({ id: surprises.id })
    .from(surprises)
    .where(eq(surprises.drawingDigest, drawingDigest(parsed.value)))
    .limit(1);
  return { ok: true, value: rows.length > 0 };
}

/**
 * Gives a surprise its first drawing. Owner-scoped: someone else's id behaves like a missing one.
 * Only works while the surprise has no drawing yet (replacing a QR is a separate operation, because
 * it must change the secret token at the same time).
 * If two owners submit the same drawing at once, the unique index lets exactly one win.
 */
export async function setSurpriseDrawing(
  db: Db,
  ownerId: string,
  surpriseId: string,
  input: unknown,
): Promise<Result<true>> {
  const parsed = parseDrawing(input);
  if (!parsed.ok) return parsed;
  try {
    const rows = await db
      .update(surprises)
      .set({ drawing: parsed.value, drawingDigest: drawingDigest(parsed.value) })
      .where(and(eq(surprises.id, surpriseId), eq(surprises.ownerId, ownerId), isNull(surprises.drawing)))
      .returning({ id: surprises.id });
    if (rows.length > 0) return { ok: true, value: true };
  } catch (err) {
    if (isDigestConflict(err)) return fail(MSG_TAKEN);
    throw err;
  }
  // Nothing updated: either not this owner's surprise, or it already has a QR. Tell them apart.
  const own = await db
    .select({ drawing: surprises.drawing })
    .from(surprises)
    .where(and(eq(surprises.id, surpriseId), eq(surprises.ownerId, ownerId)))
    .limit(1);
  if (own.length === 0) return fail(MSG_NOT_FOUND);
  return fail(MSG_HAS_QR);
}
