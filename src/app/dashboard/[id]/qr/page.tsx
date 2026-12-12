import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { getOwnedQr } from "../../../../lib/surprises/owned-qr.ts";
import { DrawingBoard } from "../../../ui/drawing-board.tsx";
import { QrExport } from "../../../ui/qr-export.tsx";
import { ReplaceQr } from "../../../ui/replace-qr.tsx";

export const metadata = {
  title: "Your QR - FancyQR",
  robots: { index: false },
  referrer: "no-referrer" as const,
};

export default function QrPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main id="main" className="fq-page">
      <div className="fq-pagehead">
        <div>
          <h1>Your QR</h1>
          <p className="fq-muted">This picture is the only key to your surprise. Draw it once, then hand it over.</p>
        </div>
        <p>
          <Link className="fq-back" href="/dashboard">Back to dashboard</Link>
        </p>
      </div>
      {/* Reading the cookie and the route params both happen inside this boundary. */}
      <Suspense fallback={<p>Loading...</p>}>
        <QrContent params={params} />
      </Suspense>
    </main>
  );
}

async function QrContent({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  if (id.length === 0 || id.length > 64) notFound();
  const qr = await getOwnedQr(await getDb(), user.id, id);
  if (!qr) notFound(); // missing and someone else's look the same
  return (
    <>
      <h2 style={{ marginTop: 0 }}>{qr.title}</h2>
      {qr.drawing === null ? (
        <DrawingBoard surpriseId={qr.id} />
      ) : (
        <>
          <QrExport key={`export-${qr.shareToken}`} drawing={qr.drawing} token={qr.shareToken} />
          <p className="fq-muted" style={{ marginTop: "1.5rem" }}>
            <Link href={`/dashboard/${qr.id}/edit`} prefetch={false} className="fq-link">
              Edit this surprise
            </Link>{" "}
            (the QR stays the same)
          </p>
          {/* Keyed by the secret: once the QR is replaced the screen starts closed again, on the new QR. */}
          <ReplaceQr key={`replace-${qr.shareToken}`} surpriseId={qr.id} />
        </>
      )}
    </>
  );
}
