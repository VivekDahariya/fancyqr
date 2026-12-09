import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { surprises } from "../../db/schema.ts";
import { isShareToken } from "../auth/tokens.ts";
import { drawingDigest, parseDrawing } from "./drawing.ts";
import { viewSurprise, type ViewResult } from "./service.ts";

/**
 * Opens a surprise from what the QR scanner read: the secret token AND the exact drawing.
 * Both must belong to the same surprise. Every mismatch (malformed input, unknown token, wrong
 * drawing, a surprise that has no drawing) answers { status: "not_found" } - the same answer as
 * an unknown or revoked surprise, so a caller cannot learn which part was wrong or whether
 * anything exists.
 *
 * INVARIANT: replacing a surprise's QR must change share_token together with the drawing. The
 * consume step that follows the check matches on share_token only, so a replaced token is what
 * makes a QR that was replaced between the check and the consume fail.
 */
export async function viewSurpriseByQr(
  db: Db,
  shareToken: unknown,
  drawing: unknown,
  viewerKey: unknown,
): Promise<ViewResult> {
  if (!isShareToken(shareToken)) return { status: "not_found" };
  const parsed = parseDrawing(drawing);
  if (!parsed.ok) return { status: "not_found" };

  const match = await db
    .select({ id: surprises.id })
    .from(surprises)
    .where(and(eq(surprises.shareToken, shareToken), eq(surprises.drawingDigest, drawingDigest(parsed.value))))
    .limit(1);
  if (match.length === 0) return { status: "not_found" };

  return viewSurprise(db, shareToken, viewerKey);
}
