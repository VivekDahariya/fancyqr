"use client";

import Link from "next/link";
import { PixelGift } from "./ui/pixel-art.tsx";

/** Shown when a page fails while it is being drawn. The message of the error is never shown: it can hold details of the server. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="fq-page fq-page-narrow">
      <PixelGift confetti className="fq-art" />
      <h1>Something went wrong</h1>
      <p className="fq-muted">The page could not be shown. You can try again, or go back to the home page.</p>
      <div className="fq-btn-row">
        <button type="button" onClick={reset} className="fq-btn fq-btn-primary">
          Try again
        </button>
        <Link href="/" className="fq-btn">
          Go to the home page
        </Link>
      </div>
      {error.digest ? <p className="fq-muted" style={{ marginTop: "1.5rem", fontSize: "0.85rem" }}>Reference: {error.digest}</p> : null}
    </main>
  );
}
