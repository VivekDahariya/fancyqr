import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { getStorageUsage } from "../../../../lib/media/usage-query.ts";
import { MAX_SCANS_LIMIT, MAX_VIEWERS_LIMIT, TITLE_MAX } from "../../../../lib/surprises/validation.ts";
import { DeckEditor } from "../../../ui/deck-editor.tsx";

export const metadata = { title: "New slide surprise - FancyQR" };

export default function NewDeckSurprisePage() {
  return (
    <main>
      <h1>Create a slide surprise</h1>
      <p>
        <Link href="/dashboard/new">Back</Link>
      </p>
      {/* The cookie read happens inside this boundary so the shell can still prerender. */}
      <Suspense fallback={<p>Loading...</p>}>
        <NewDeckContent />
      </Suspense>
    </main>
  );
}

async function NewDeckContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const storage = await getStorageUsage(await getDb(), user.id);
  return <DeckEditor limits={{ titleMax: TITLE_MAX, maxScans: MAX_SCANS_LIMIT, maxViewers: MAX_VIEWERS_LIMIT }} storage={storage} />;
}
