"use server";

import { getDb } from "../../db/index.ts";
import { checkViewAllowed } from "../../lib/auth/limits.ts";
import { getClientIp } from "../../lib/auth/request-ip.ts";
import { isShareToken } from "../../lib/auth/tokens.ts";
import type { Deck } from "../../lib/deck/types.ts";
import { loadDeckForView } from "../../lib/surprises/content.ts";
import { parseDrawing } from "../../lib/surprises/drawing.ts";
import { viewSurpriseByQr } from "../../lib/surprises/qr-view.ts";
import type { ViewableSurprise } from "../../lib/surprises/service.ts";
import { UNAVAILABLE_MESSAGE, viewFailureMessage } from "../../lib/surprises/view-messages.ts";
import { getOrCreateViewerKey } from "../../lib/viewer/device-cookie.ts";

/** deck is null for surprises made before decks existed: the viewer then shows the plain title and text. */
export type OpenedSurprise = ViewableSurprise & { deck: Deck | null };

export type ScanResult =
  | { status: "ok"; surprise: OpenedSurprise }
  | { status: "error"; message: string };

// The only place a view is consumed. The scanner page reads the QR image in the browser and
// sends just the secret token and the drawing digits here - never the picture itself. Arguments
// come from the client, so they are checked as unknown. Anything that does not match one
// surprise exactly gets the same generic message, so nothing reveals what exists.
export async function openByQrAction(token: unknown, drawing: unknown): Promise<ScanResult> {
  // Malformed input never reaches the rate limiter, the cookie or the database.
  if (!isShareToken(token) || !parseDrawing(drawing).ok) {
    return { status: "error", message: UNAVAILABLE_MESSAGE };
  }

  const db = await getDb();
  const gate = await checkViewAllowed(db, { ip: await getClientIp() });
  if (!gate.ok) return { status: "error", message: gate.error };

  const viewerKey = await getOrCreateViewerKey();
  const result = await viewSurpriseByQr(db, token, drawing, viewerKey);
  if (result.status === "ok") {
    // Read only after the viewer was admitted and the view was counted; it decides nothing.
    return { status: "ok", surprise: { ...result.surprise, deck: await loadDeckForView(db, token) } };
  }
  return { status: "error", message: viewFailureMessage(result.status) };
}
