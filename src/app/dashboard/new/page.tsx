import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "../../../db/index.ts";
import { getCurrentUser } from "../../../lib/auth/current-user.ts";
import { MSG_TOO_MANY_SURPRISES, hasRoomForSurprise } from "../../../lib/surprises/cap.ts";
import {
  MAX_SCANS_LIMIT,
  MAX_VIEWERS_LIMIT,
  TEXT_MAX,
  TITLE_MAX,
} from "../../../lib/surprises/validation.ts";
import { CreateSurpriseForm } from "../../ui/create-surprise-form.tsx";

export const metadata = { title: "New surprise - FancyQR" };

export default function NewSurprisePage() {
  return (
    <main>
      <h1>Create a surprise</h1>
      <p>
        <Link href="/dashboard">Back to dashboard</Link>
      </p>
      <p>
        <Link href="/dashboard/new/deck">Try the new slide editor (unfinished: text editing is coming)</Link>
      </p>
      {/* The cookie read happens inside this boundary so the shell can still prerender. */}
      <Suspense fallback={<p>Loading...</p>}>
        <NewSurpriseContent />
      </Suspense>
    </main>
  );
}

async function NewSurpriseContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await hasRoomForSurprise(await getDb(), user.id))) return <p data-testid="surprise-cap">{MSG_TOO_MANY_SURPRISES}</p>;
  return (
    <CreateSurpriseForm
      limits={{
        titleMax: TITLE_MAX,
        textMax: TEXT_MAX,
        maxScans: MAX_SCANS_LIMIT,
        maxViewers: MAX_VIEWERS_LIMIT,
      }}
    />
  );
}
