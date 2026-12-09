"use server";

import { redirect } from "next/navigation";
import { getDb } from "../../db/index.ts";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { checkDrawingCheckAllowed } from "../../lib/auth/limits.ts";
import { MSG_NOT_FOUND, isDrawingTaken, setSurpriseDrawing } from "../../lib/surprises/drawing.ts";

export type CheckDrawingResult =
  | { status: "free" }
  | { status: "taken" }
  | { status: "error"; message: string };

export type SaveDrawingState = { error?: string } | undefined;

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
  redirect(`/dashboard/${encodeURIComponent(id)}/qr`); // redirect() throws internally, so it must stay outside any try/catch
}
