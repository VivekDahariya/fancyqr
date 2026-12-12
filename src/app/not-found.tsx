import type { Metadata } from "next";
import Link from "next/link";
import { PixelGift } from "./ui/pixel-art.tsx";

export const metadata: Metadata = { title: "Page not found - FancyQR" };

export default function NotFound() {
  return (
    <main id="main" className="fq-page fq-page-narrow">
      <PixelGift confetti className="fq-art" />
      <h1>This page could not be found</h1>
      <p className="fq-muted">This page is not here. The address may be mistyped, or the page may have been taken down.</p>
      <div className="fq-btn-row">
        <Link href="/" className="fq-btn fq-btn-primary">
          Go to the home page
        </Link>
        <Link href="/scan" className="fq-btn">
          Scan a QR
        </Link>
      </div>
    </main>
  );
}
