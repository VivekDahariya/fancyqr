import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "../../db/index.ts";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { getStorageUsage } from "../../lib/media/usage-query.ts";
import { MAX_SURPRISES_PER_USER, MSG_TOO_MANY_SURPRISES } from "../../lib/surprises/cap.ts";
import { listOwnedSurprises } from "../../lib/surprises/service.ts";
import { logoutAction } from "../actions/auth.ts";
import { deleteSurpriseAction, revokeSurpriseAction } from "../actions/surprises.ts";
import { AutoRefresh } from "../ui/auto-refresh.tsx";
import { ConfirmAction } from "../ui/confirm-action.tsx";
import { StorageMeter } from "../ui/storage-meter.tsx";

export const metadata = { title: "Dashboard - FancyQR" };

export default function DashboardPage() {
  return (
    <main>
      <h1>Dashboard</h1>
      {/* The cookie read happens inside this boundary so the shell can still prerender. */}
      <Suspense fallback={<p>Loading...</p>}>
        <DashboardContent />
      </Suspense>
    </main>
  );
}

function statusOf(s: { revoked: boolean; scansUsed: number; maxScans: number }): string {
  if (s.revoked) return "Revoked";
  if (s.scansUsed >= s.maxScans) return "All views used";
  return "Active";
}

async function DashboardContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const surprises = await listOwnedSurprises(db, user.id);
  const storage = await getStorageUsage(db, user.id);
  return (
    <>
      <AutoRefresh intervalMs={5000} />
      <p>Signed in as {user.email}</p>
      <StorageMeter usage={storage} />
      <form action={logoutAction}>
        <button type="submit">Log out</button>
      </form>
      {surprises.length >= MAX_SURPRISES_PER_USER ? (
        <p data-testid="surprise-cap">{MSG_TOO_MANY_SURPRISES}</p>
      ) : (
        <p>
          <Link href="/dashboard/new">Create a surprise</Link>
        </p>
      )}
      <h2>Your surprises</h2>
      <p data-testid="surprise-count">
        {surprises.length} of {MAX_SURPRISES_PER_USER} surprises
      </p>
      {surprises.length === 0 ? (
        <p>You have not created any surprises yet.</p>
      ) : (
        <ul>
          {surprises.map((s) => (
            <li key={s.id}>
              <strong>{s.title}</strong> - {statusOf(s)}
              <br />
              {s.scansUsed} of {s.maxScans} views used, {s.viewersUsed} of {s.maxViewers} devices
              used ({s.maxScansPerDevice} views per device), saving{" "}
              {s.allowDownload ? "allowed" : "not allowed"}, created{" "}
              {s.createdAt.toISOString().slice(0, 10)}
              <br />
              <Link href={`/dashboard/${s.id}/qr`} prefetch={false}>
                QR image
              </Link>{" "}
              <Link href={`/dashboard/${s.id}/edit`} prefetch={false}>
                Edit
              </Link>
              {!s.revoked ? (
                <ConfirmAction
                  action={revokeSurpriseAction}
                  id={s.id}
                  label="Revoke"
                  confirmLabel="Yes, revoke it"
                  question={`Revoke "${s.title}"? Nobody will be able to open it any more, and this cannot be undone.`}
                />
              ) : null}
              <ConfirmAction
                action={deleteSurpriseAction}
                id={s.id}
                label="Delete"
                confirmLabel="Yes, delete it"
                question={`Delete "${s.title}"? Its QR stops working for good and its pictures and videos are deleted. This cannot be undone.`}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
