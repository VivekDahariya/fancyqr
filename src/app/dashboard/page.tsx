import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "../../db/index.ts";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { getStorageUsage } from "../../lib/media/usage-query.ts";
import { MAX_SURPRISES_PER_USER, MSG_TOO_MANY_SURPRISES } from "../../lib/surprises/cap.ts";
import { listOwnedSurprises } from "../../lib/surprises/service.ts";
import { deleteSurpriseAction, revokeSurpriseAction } from "../actions/surprises.ts";
import styles from "./dashboard.module.css";
import { AutoRefresh } from "../ui/auto-refresh.tsx";
import { ConfirmAction } from "../ui/confirm-action.tsx";
import { PixelGift } from "../ui/pixel-art.tsx";
import { StorageMeter } from "../ui/storage-meter.tsx";

export const metadata = { title: "Dashboard - FancyQR" };

export default function DashboardPage() {
  return (
    <main id="main" className="fq-page">
      <h1>Dashboard</h1>
      {/* The cookie read happens inside this boundary so the shell can still prerender. */}
      <Suspense fallback={<p>Loading...</p>}>
        <DashboardContent />
      </Suspense>
    </main>
  );
}

function statusOf(s: { revoked: boolean; scansUsed: number; maxScans: number }): { text: string; tone: string } {
  if (s.revoked) return { text: "Revoked", tone: styles.revoked };
  if (s.scansUsed >= s.maxScans) return { text: "All views used", tone: styles.used };
  return { text: "Active", tone: styles.active };
}

async function DashboardContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const surprises = await listOwnedSurprises(db, user.id);
  const storage = await getStorageUsage(db, user.id);
  const full = surprises.length >= MAX_SURPRISES_PER_USER;
  return (
    <>
      <AutoRefresh intervalMs={5000} />
      <div className={`fq-card ${styles.account}`}>
        <p className="fq-muted">Signed in as {user.email}</p>
        <StorageMeter usage={storage} />
      </div>
      <div className={styles.listHead}>
        <div>
          <h2>Your surprises</h2>
          <p className={styles.count} data-testid="surprise-count">
            {surprises.length} of {MAX_SURPRISES_PER_USER} surprises
          </p>
        </div>
        {full ? null : (
          <Link href="/dashboard/new" className="fq-btn fq-btn-primary">
            Create a surprise
          </Link>
        )}
      </div>
      {full ? (
        <p data-testid="surprise-cap" className="fq-note">
          {MSG_TOO_MANY_SURPRISES}
        </p>
      ) : null}
      {surprises.length === 0 ? (
        <div className={`fq-card ${styles.empty}`}>
          <PixelGift confetti className="fq-art" />
          <p>Nothing is wrapped yet. Make your first surprise and it will show up here.</p>
        </div>
      ) : (
        <ul className={styles.list}>
          {surprises.map((s) => {
            const status = statusOf(s);
            return (
              <li key={s.id} className={`fq-card ${styles.item}`}>
                <div className={styles.top}>
                  <strong className={styles.title}>{s.title}</strong>
                  <span className={`${styles.badge} ${status.tone}`}>{status.text}</span>
                </div>
                <progress
                  className={styles.bar}
                  value={Math.min(s.scansUsed, s.maxScans)}
                  max={s.maxScans}
                  aria-label={`${s.scansUsed} of ${s.maxScans} views used`}
                />
                <dl className={styles.stats}>
                  <dt>Views</dt>
                  <dd>
                    {s.scansUsed} of {s.maxScans} used
                  </dd>
                  <dt>Devices</dt>
                  <dd>
                    {s.viewersUsed} of {s.maxViewers} used ({s.maxScansPerDevice} views per device)
                  </dd>
                  <dt>Saving</dt>
                  <dd>{s.allowDownload ? "allowed" : "not allowed"}</dd>
                  <dt>Created</dt>
                  <dd>{s.createdAt.toISOString().slice(0, 10)}</dd>
                </dl>
                <div className={styles.actions}>
                  <Link href={`/dashboard/${s.id}/qr`} prefetch={false} className="fq-btn fq-btn-small">
                    QR image
                  </Link>
                  <Link href={`/dashboard/${s.id}/edit`} prefetch={false} className="fq-btn fq-btn-small">
                    Edit
                  </Link>
                  {!s.revoked ? (
                    <ConfirmAction
                      action={revokeSurpriseAction}
                      id={s.id}
                      label="Revoke"
                      confirmLabel="Yes, revoke it"
                      question={`Revoke "${s.title}"? Nobody will be able to open it any more, and this cannot be undone.`}
                      danger
                    />
                  ) : null}
                  <ConfirmAction
                    action={deleteSurpriseAction}
                    id={s.id}
                    label="Delete"
                    confirmLabel="Yes, delete it"
                    question={`Delete "${s.title}"? Its QR stops working for good and its pictures and videos are deleted. This cannot be undone.`}
                    danger
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
