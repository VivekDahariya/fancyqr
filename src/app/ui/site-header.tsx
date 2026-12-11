import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser } from "../../lib/auth/current-user.ts";
import { logoutAction } from "../actions/auth.ts";
import styles from "./site-header.module.css";

/** A tiny pixel-QR mark: three finder squares and a few loose cells. */
function Mark() {
  return (
    <svg className={styles.mark} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="9" height="9" rx="2" fill="currentColor" />
      <rect x="14" y="1" width="9" height="9" rx="2" fill="currentColor" />
      <rect x="1" y="14" width="9" height="9" rx="2" fill="currentColor" />
      <rect x="14" y="14" width="4" height="4" rx="1" fill="var(--accent)" />
      <rect x="19" y="19" width="4" height="4" rx="1" fill="var(--accent)" />
      <rect x="19" y="14" width="4" height="4" rx="1" fill="currentColor" />
    </svg>
  );
}

/** The links that depend on who is signed in. Reads the session cookie, so it sits inside a Suspense boundary. */
async function AccountLinks() {
  const user = await getCurrentUser();
  if (user) {
    return (
      <>
        <Link href="/dashboard" className="fq-btn fq-btn-quiet fq-btn-small">
          Dashboard
        </Link>
        <form action={logoutAction} className={styles.navForm}>
          <button type="submit" className="fq-btn fq-btn-small">
            Log out
          </button>
        </form>
      </>
    );
  }
  return (
    <>
      <Link href="/login" className="fq-btn fq-btn-quiet fq-btn-small">
        Log in
      </Link>
      <Link href="/signup" className="fq-btn fq-btn-primary fq-btn-small">
        Sign up
      </Link>
    </>
  );
}

export function SiteHeader() {
  return (
    <header className={styles.header}>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <div className={styles.bar}>
        <Link href="/" className={styles.brand} aria-label="FancyQR home">
          <Mark />
          <span className={styles.brandText}>FancyQR</span>
        </Link>
        <nav className={styles.nav} aria-label="Main">
          <Link href="/scan" className="fq-btn fq-btn-quiet fq-btn-small">
            Scan a QR
          </Link>
          <Suspense fallback={null}>
            <AccountLinks />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}
