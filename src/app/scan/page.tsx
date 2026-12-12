import Link from "next/link";
import { PixelTicket } from "../ui/pixel-art.tsx";
import { QrScanner } from "../ui/qr-scanner.tsx";

export const metadata = {
  title: "Scan a QR - FancyQR",
  robots: { index: false },
  referrer: "no-referrer" as const,
};

export default function ScanPage() {
  return (
    <main id="main" className="fq-page fq-page-center">
      <PixelTicket className="fq-art fq-art-center" />
      <h1>Scan a QR</h1>
      <p>
        <Link className="fq-back" href="/">Back to home</Link>
      </p>
      <QrScanner />
    </main>
  );
}
