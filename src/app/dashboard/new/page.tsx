import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "../../../db/index.ts";
import { getCurrentUser } from "../../../lib/auth/current-user.ts";
import { getStorageUsage } from "../../../lib/media/usage-query.ts";
import { MSG_TOO_MANY_SURPRISES, hasRoomForSurprise } from "../../../lib/surprises/cap.ts";
import { MAX_SCANS_LIMIT, MAX_VIEWERS_LIMIT, TITLE_MAX } from "../../../lib/surprises/validation.ts";
import { DeckEditor } from "../../ui/deck-editor.tsx";

export const metadata = { title: "New surprise - FancyQR" };

export default function NewSurprisePage() {
  return (
    <main id="main" className="fq-page fq-page-studio">
      <div className="fq-pagehead">
        <div>
          <p className="fq-tag">New surprise</p>
          <h1>Create a surprise</h1>
          <p className="fq-muted">Pick a look, fill the slides, choose who can open it. Its QR comes next.</p>
        </div>
        <p>
          <Link className="fq-back" href="/dashboard">Back to dashboard</Link>
        </p>
      </div>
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
  const db = await getDb();
  // Said before anything is designed, so nobody builds a surprise they cannot save. The save checks it again.
  if (!(await hasRoomForSurprise(db, user.id))) return <p data-testid="surprise-cap">{MSG_TOO_MANY_SURPRISES}</p>;
  const storage = await getStorageUsage(db, user.id);
  return <DeckEditor limits={{ titleMax: TITLE_MAX, maxScans: MAX_SCANS_LIMIT, maxViewers: MAX_VIEWERS_LIMIT }} storage={storage} />;
}
