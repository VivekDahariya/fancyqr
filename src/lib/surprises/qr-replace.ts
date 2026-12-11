import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { surprises } from "../../db/schema.ts";
import { newShareToken } from "../auth/tokens.ts";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import { MSG_BAD_DRAWING, MSG_NOT_FOUND, MSG_TAKEN, drawingDigest, isDigestConflict, parseDrawing } from "./drawing.ts";

export const MSG_NO_QR = "This surprise has no QR yet. Draw one first.";

/**
 * Gives a surprise a NEW QR: a new secret token and a new drawing, in one atomic batch, and starts the count again
 * (views used and devices seen are cleared). The old QR image stops working the moment this succeeds.
 * The token must change together with the drawing (see viewSurpriseByQr). Owner-scoped: someone else's id behaves
 * like a missing one. If another surprise already uses the drawing, the unique index refuses the whole batch and
 * nothing changes. The content, the limits and the revoked flag are left alone.
 */
export async function replaceSurpriseQr(
  db: Db,
  ownerId: string,
  surpriseId: unknown,
  drawingInput: unknown,
): Promise<Result<{ shareToken: string }>> {
  if (typeof surpriseId !== "string" || surpriseId.length === 0 || surpriseId.length > 64) return fail(MSG_NOT_FOUND);
  const drawing = parseDrawing(drawingInput);
  if (!drawing.ok) return fail(MSG_BAD_DRAWING);

  const own = await db
    .select({ drawing: surprises.drawing })
    .from(surprises)
    .where(and(eq(surprises.id, surpriseId), eq(surprises.ownerId, ownerId)))
    .limit(1);
  if (own.length === 0) return fail(MSG_NOT_FOUND);
  if (own[0].drawing === null) return fail(MSG_NO_QR);

  const shareToken = newShareToken();
  try {
    const results = await db.$client.batch(
      [
        {
          sql: `UPDATE surprises SET share_token = ?, drawing = ?, drawing_digest = ?, scans_used = 0
                WHERE id = ? AND owner_id = ? AND drawing IS NOT NULL`,
          args: [shareToken, drawing.value, drawingDigest(drawing.value), surpriseId, ownerId],
        },
        // Must stay directly after the update: changes() is what that update did.
        { sql: `DELETE FROM viewers WHERE surprise_id = ? AND changes() > 0`, args: [surpriseId] },
      ],
      "write",
    );
    if (results[0].rowsAffected !== 1) return fail(MSG_NOT_FOUND);
  } catch (err) {
    if (isDigestConflict(err)) return fail(MSG_TAKEN);
    throw err;
  }
  return ok({ shareToken });
}
