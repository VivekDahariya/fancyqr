"use server";

import { redirect } from "next/navigation";
import { getDb } from "../../db/index.ts";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { checkDrawingCheckAllowed } from "../../lib/auth/limits.ts";
import { MSG_NOT_FOUND, isDrawingTaken, setSurpriseDrawing } from "../../lib/surprises/drawing.ts";
import { replaceSurpriseQr } from "../../lib/surprises/qr-replace.ts";

export type CheckDrawingResult =
  | { status: "free" }
  | { status: "taken" }
  | { status: "error"; message: string };

/** done: the QR was saved or replaced; the browser then loads the QR page fresh (see DrawingBoard). */
export type SaveDrawingState = { error?: string; done?: boolean } | undefined;

// The owner always comes from the session, never from the submitted form.

/** Advisory "is this drawing already used?" check. The unique index still decides at save time. */
export async function checkDrawingAction(drawing: string): Promise<CheckDrawingResult> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const gate = await checkDrawingCheckAllowed(db, { userId: user.id });
  if (!gate.ok) return { status: "error", message: gate.error };
  const taken = await isDrawingTaken(db, drawing);
  if (!taken.ok) return { status: "error", message: taken.error };
  return { status: taken.value ? "taken" : "free" };
}

function readId(formData: FormData): string | null {
  const id = formData.get("id");
  return typeof id === "string" && id.length > 0 && id.length <= 64 ? id : null;
}

export async function saveDrawingAction(
  _prev: SaveDrawingState,
  formData: FormData,
): Promise<SaveDrawingState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const id = readId(formData);
  if (!id) return { error: MSG_NOT_FOUND };
  const result = await setSurpriseDrawing(await getDb(), user.id, id, formData.get("drawing"));
  if (!result.ok) return { error: result.error };
  // No redirect() here on purpose, for the same reason as in replaceQrAction: the QR page is already on screen (showing the
  // drawing board), and a soft redirect to the same address left the board there instead of the finished QR.
  return { done: true };
}

// Gives the surprise a NEW QR (new secret and new drawing). The old image stops working at once.
export async function replaceQrAction(
  _prev: SaveDrawingState,
  formData: FormData,
): Promise<SaveDrawingState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const id = readId(formData);
  if (!id) return { error: MSG_NOT_FOUND };
  const result = await replaceSurpriseQr(await getDb(), user.id, id, formData.get("drawing"));
  if (!result.ok) return { error: result.error };
  // No redirect() here on purpose: the QR page is already on screen showing the OLD QR, and a soft redirect to the same
  // address left that old QR beside the new one. The browser loads the page again from scratch instead.
  return { done: true };
}
