import Link from "next/link";
import { SITE_NAME } from "../../lib/site-info.ts";
import styles from "./site-footer.module.css";

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.bar}>
        <span>{SITE_NAME}: surprises with a secret key</span>
        <nav className={styles.links} aria-label="About">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </div>
    </footer>
  );
}
