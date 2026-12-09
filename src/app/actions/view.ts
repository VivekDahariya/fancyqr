"use server";

import { getDb } from "../../db/index.ts";
import { checkViewAllowed } from "../../lib/auth/limits.ts";
import { getClientIp } from "../../lib/auth/request-ip.ts";
import { isShareToken } from "../../lib/auth/tokens.ts";
import { viewSurprise, type ViewableSurprise } from "../../lib/surprises/service.ts";
import { UNAVAILABLE_MESSAGE, viewFailureMessage } from "../../lib/surprises/view-messages.ts";
import { getOrCreateViewerKey } from "../../lib/viewer/device-cookie.ts";

export type OpenState =
  | undefined
  | { status: "ok"; surprise: ViewableSurprise }
  | { status: "error"; message: string };

// The only place a view is consumed. Opening the page itself never touches the database,
// so link previews and prefetches cannot use up a viewer's limited views.
export async function openSurpriseAction(
  _prev: OpenState,
  formData: FormData,
): Promise<OpenState> {
  const token = formData.get("token");
  // A malformed token never reaches the cookie or the database.
  if (!isShareToken(token)) return { status: "error", message: UNAVAILABLE_MESSAGE };

  const db = await getDb();
  const gate = await checkViewAllowed(db, { ip: await getClientIp() });
  if (!gate.ok) return { status: "error", message: gate.error };

  const viewerKey = await getOrCreateViewerKey();
  const result = await viewSurprise(db, token, viewerKey);
  if (result.status === "ok") return { status: "ok", surprise: result.surprise };
  return { status: "error", message: viewFailureMessage(result.status) };
}
