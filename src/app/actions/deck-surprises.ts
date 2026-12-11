"use server";

import { redirect } from "next/navigation";
import { getDb } from "../../db/index.ts";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { removeUnusedMedia } from "../../lib/media/release.ts";
import { getStorage } from "../../lib/storage/index.ts";
import { deckSurpriseInputFromForm } from "../../lib/surprises/deck-form.ts";
import { createDeckSurprise } from "../../lib/surprises/deck-service.ts";
import { updateDeckSurprise } from "../../lib/surprises/deck-update.ts";
import { MSG_NOT_FOUND } from "../../lib/surprises/drawing.ts";

export type DeckFormState = { error?: string } | undefined;

// The owner always comes from the session, never from the submitted form.

export async function createDeckSurpriseAction(_prev: DeckFormState, formData: FormData): Promise<DeckFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(formData instanceof FormData)) return { error: "Invalid input." };
  const result = await createDeckSurprise(await getDb(), user.id, deckSurpriseInputFromForm(formData));
  if (!result.ok) return { error: result.error };
  redirect(`/dashboard/${result.value.id}/qr`); // redirect() throws internally, so it must stay outside any try/catch
}

// Saves an edit. The id comes from the form but is only ever used together with the session's owner, so an id that is
// missing, malformed or someone else's gets the same answer as one that does not exist.
export async function updateDeckSurpriseAction(_prev: DeckFormState, formData: FormData): Promise<DeckFormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(formData instanceof FormData)) return { error: "Invalid input." };
  const id = formData.get("id");
  if (typeof id !== "string") return { error: MSG_NOT_FOUND };
  const db = await getDb();
  const result = await updateDeckSurprise(db, user.id, id, deckSurpriseInputFromForm(formData));
  if (!result.ok) return { error: result.error };
  try {
    // Files the edit dropped. If one cannot be removed now, the old-uploads sweep takes it later; the edit stays saved.
    await removeUnusedMedia(db, getStorage(), user.id, result.value.released);
  } catch {
    // nothing to do: see above
  }
  redirect(`/dashboard/${encodeURIComponent(result.value.id)}/qr`); // redirect() throws internally, so it must stay outside any try/catch
}
