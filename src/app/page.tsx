import Link from "next/link";
import { PixelGift, PixelTicket } from "./ui/pixel-art.tsx";
import styles from "./page.module.css";

export default function Home() {
  return (
    <main id="main" className="fq-page">
      <section className={styles.hero}>
        <div className={styles.copy}>
          <p className="fq-tag">Surprises with a secret key</p>
          <h1>
            Surprises you can only open with a <span className={styles.nowrap}>one-of-a-kind</span> <span className={styles.hl}>picture QR</span>.
          </h1>
          <p className={styles.lead}>
            Write it, photograph it, film it, then lock it behind a QR you draw yourself. Whoever holds the picture holds
            the key; there is no link to forward.
          </p>
          <div className="fq-btn-row">
            <Link href="/scan" className="fq-btn fq-btn-primary">
              Scan QR
            </Link>
            <Link href="/dashboard" className="fq-btn">
              Create a surprise
            </Link>
          </div>
        </div>
        <div className={styles.art} aria-hidden="true">
          <div className={styles.ticket}>
            <PixelTicket className={styles.ticketPicture} />
          </div>
        </div>
      </section>

      <h2 id="how" className={styles.sectionTitle}>
        How it works
      </h2>
      <ol className={styles.steps} aria-labelledby="how">
        <li className={`fq-card ${styles.step} ${styles.stepOne}`}>
          <span className={styles.num} aria-hidden="true">
            1
          </span>
          <h3>Make a surprise</h3>
          <p>Fill up to five slides with your words, photos, videos, shapes and doodles.</p>
        </li>
        <li className={`fq-card ${styles.step} ${styles.stepTwo}`}>
          <span className={styles.num} aria-hidden="true">
            2
          </span>
          <h3>Draw its QR</h3>
          <p>Paint a pixel picture of your own, or start from a photo. It becomes a QR that only works here.</p>
        </li>
        <li className={`fq-card ${styles.step} ${styles.stepThree}`}>
          <span className={styles.num} aria-hidden="true">
            3
          </span>
          <h3>Hand it over</h3>
          <p>Send the image. Your friend taps Scan QR, shows it to the camera, and the surprise opens.</p>
        </li>
      </ol>

      <section className={styles.promise} aria-labelledby="control">
        <div className={styles.stub} aria-hidden="true">
          <PixelGift className={styles.stubArt} />
        </div>
        <div className={styles.promiseBody}>
          <h2 id="control">You stay in control</h2>
          <p>
            You decide how many times it can open, on how many devices, and whether it can be saved. Changed your mind?
            Revoke it and it stays closed for good.
          </p>
          <ul className={styles.limits} aria-label="What you can limit">
            <li>Total views</li>
            <li>Devices</li>
            <li>Views per device</li>
            <li>Saving</li>
          </ul>
        </div>
      </section>
    </main>
  );
}
