import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { getOwnedQr } from "../../../../lib/surprises/owned-qr.ts";
import { DrawingBoard } from "../../../ui/drawing-board.tsx";
import { QrExport } from "../../../ui/qr-export.tsx";

export const metadata = {
  title: "Your QR - FancyQR",
  robots: { index: false },
  referrer: "no-referrer" as const,
};

export default function QrPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main>
      <h1>Your QR</h1>
      <p>
        <Link href="/dashboard">Back to dashboard</Link>
      </p>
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
      <h2>{qr.title}</h2>
      {qr.drawing === null ? (
        <DrawingBoard surpriseId={qr.id} />
      ) : (
        <QrExport drawing={qr.drawing} token={qr.shareToken} />
      )}
    </>
  );
}
