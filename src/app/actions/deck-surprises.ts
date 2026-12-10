"use server";

import { redirect } from "next/navigation";
import { getDb } from "../../db/index.ts";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { deckSurpriseInputFromForm } from "../../lib/surprises/deck-form.ts";
import { createDeckSurprise } from "../../lib/surprises/deck-service.ts";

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
