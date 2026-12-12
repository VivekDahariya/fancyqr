import type { Metadata } from "next";
import { Figtree, Fraunces, Silkscreen } from "next/font/google";
import "./globals.css";
import { SiteFooter } from "./ui/site-footer.tsx";
import { SiteHeader } from "./ui/site-header.tsx";

// The three faces of the site: a friendly sans for the interface, a soft serif for headings, and a pixel face for tiny labels and the logo.
const ui = Figtree({
  variable: "--font-ui",
  subsets: ["latin"],
  display: "swap",
});

const display = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  axes: ["SOFT", "WONK"],
  display: "swap",
});

const pixel = Silkscreen({
  variable: "--font-pixel",
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
});

// The address the preview image and icons are resolved against. On Vercel it is the production domain; on a computer it is localhost.
const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "FancyQR",
  description: "Surprises you can only open with a one-of-a-kind picture QR.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${ui.variable} ${display.variable} ${pixel.variable}`}>
      <body>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
