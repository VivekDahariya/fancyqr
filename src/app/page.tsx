import Link from "next/link";
import styles from "./page.module.css";

export default function Home() {
  return (
    <main id="main" className="fq-page">
      <section className={styles.hero}>
        <p className={styles.eyebrow}>Surprises with a secret key</p>
        <h1>FancyQR</h1>
        <p className={styles.lead}>Surprises you can only open with a one-of-a-kind picture QR.</p>
        <div className="fq-btn-row">
          <Link href="/scan" className="fq-btn fq-btn-primary">
            Scan QR
          </Link>
          <Link href="/dashboard" className="fq-btn">
            Create a surprise
          </Link>
        </div>
      </section>

      <ol className={styles.steps} aria-label="How it works">
        <li className={`fq-card ${styles.step}`}>
          <span className={styles.num} aria-hidden="true">
            1
          </span>
          <h2>Make a surprise</h2>
          <p>Build up to five slides with your words, photos, videos, shapes and drawings.</p>
        </li>
        <li className={`fq-card ${styles.step}`}>
          <span className={styles.num} aria-hidden="true">
            2
          </span>
          <h2>Draw its QR</h2>
          <p>Paint your own pixel picture. It turns into a QR that only works on this site.</p>
        </li>
        <li className={`fq-card ${styles.step}`}>
          <span className={styles.num} aria-hidden="true">
            3
          </span>
          <h2>Hand it over</h2>
          <p>Send the image. Your friend picks Scan QR, points the camera at it, and the surprise opens.</p>
        </li>
      </ol>

      <section className={styles.promise}>
        <h2>You stay in control</h2>
        <p>
          There is no link to forward: the picture is the only way in. You choose how many times it can be opened, on
          how many devices, and whether it can be saved.
        </p>
      </section>
    </main>
  );
}
