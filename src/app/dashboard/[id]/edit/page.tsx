import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { getStorageUsage } from "../../../../lib/media/usage-query.ts";
import { getOwnedDeck } from "../../../../lib/surprises/owned-deck.ts";
import { MAX_SCANS_LIMIT, MAX_VIEWERS_LIMIT, TITLE_MAX } from "../../../../lib/surprises/validation.ts";
import { DeckEditor } from "../../../ui/deck-editor.tsx";

export const metadata = {
  title: "Edit surprise - FancyQR",
  robots: { index: false },
  referrer: "no-referrer" as const,
};

export default function EditSurprisePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main id="main" className="fq-page fq-page-studio">
      <div className="fq-pagehead">
        <div>
          <p className="fq-tag">Editing</p>
          <h1>Edit surprise</h1>
          <p className="fq-muted">Change the slides or the limits. The QR itself stays the same.</p>
        </div>
        <p>
          <Link className="fq-back" href="/dashboard">Back to dashboard</Link>
        </p>
      </div>
      {/* Reading the cookie and the route params both happen inside this boundary. */}
      <Suspense fallback={<p>Loading...</p>}>
        <EditContent params={params} />
      </Suspense>
    </main>
  );
}

async function EditContent({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  if (id.length === 0 || id.length > 64) notFound();
  const db = await getDb();
  const owned = await getOwnedDeck(db, user.id, id);
  if (!owned) notFound(); // missing and someone else's look the same
  if (owned.status === "not_editable") {
    return <p>This surprise was made with the old form and cannot be edited here.</p>;
  }
  const storage = await getStorageUsage(db, user.id);
  return (
    <>
      {owned.revoked ? <p role="status">This surprise is revoked. You can change it, but it stays closed.</p> : null}
      <DeckEditor
        limits={{ titleMax: TITLE_MAX, maxScans: MAX_SCANS_LIMIT, maxViewers: MAX_VIEWERS_LIMIT }}
        storage={storage}
        existing={{
          id: owned.id,
          title: owned.title,
          maxScans: owned.maxScans,
          maxScansPerDevice: owned.maxScansPerDevice,
          maxViewers: owned.maxViewers,
          allowDownload: owned.allowDownload,
          scansUsed: owned.scansUsed,
          viewersUsed: owned.viewersUsed,
          deck: owned.deck,
        }}
      />
    </>
  );
}
