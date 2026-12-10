import Link from "next/link";
import { QrScanner } from "../ui/qr-scanner.tsx";

export const metadata = {
  title: "Scan a QR - FancyQR",
  robots: { index: false },
  referrer: "no-referrer" as const,
};

export default function ScanPage() {
  return (
    <main>
      <h1>Scan a QR</h1>
      <p>
        <Link href="/">Back to home</Link>
      </p>
      <QrScanner />
    </main>
  );
}
