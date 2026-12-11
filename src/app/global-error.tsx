"use client";

/** The last safety net: shown when the page frame itself (the header, the layout) fails. It has to bring its own html and body. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: "28rem", margin: "0 auto", lineHeight: 1.5 }}>
        <h1 style={{ fontSize: "1.6rem", marginBottom: "0.75rem" }}>Something went wrong</h1>
        <p>FancyQR could not be shown. Please try again in a moment.</p>
        <p>
          <button type="button" onClick={reset} style={{ font: "inherit", padding: "0.6rem 1.2rem", cursor: "pointer" }}>
            Try again
          </button>
        </p>
      </body>
    </html>
  );
}
