"use server";

import { redirect } from "next/navigation";
import { getDb } from "../../db/index.ts";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { deleteSurpriseWithFiles } from "../../lib/media/cleanup.ts";
import { getStorage } from "../../lib/storage/index.ts";
import { revokeOwnedSurprise } from "../../lib/surprises/service.ts";

// The owner always comes from the session, never from the submitted form.

function readId(formData: FormData): string | null {
  const id = formData.get("id");
  return typeof id === "string" && id.length > 0 && id.length <= 64 ? id : null;
}

// An id that is missing, malformed or belongs to someone else changes nothing and reveals nothing.
export async function revokeSurpriseAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const id = readId(formData);
  if (id) await revokeOwnedSurprise(await getDb(), user.id, id);
  redirect("/dashboard");
}

export async function deleteSurpriseAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const id = readId(formData);
  if (id) await deleteSurpriseWithFiles(await getDb(), getStorage(), user.id, id);
  redirect("/dashboard");
}
