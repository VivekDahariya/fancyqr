import type { Metadata } from "next";
import { Suspense } from "react";
import { OpenSurprise } from "../../ui/open-surprise.tsx";

// The token is in the URL, so keep it out of search engines and out of Referer headers.
export const metadata: Metadata = {
  title: "A surprise for you - FancyQR",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

// Inert on purpose: no database or cookie access, so previews and prefetches use up nothing
// and nothing about the surprise (not even whether it exists) is revealed before the button.
export default function SurprisePage({ params }: PageProps<"/s/[token]">) {
  return (
    <main>
      <h1>You have a surprise</h1>
      <Suspense fallback={<p>Loading...</p>}>
        {params.then(({ token }) => (
          <OpenSurprise token={token} />
        ))}
      </Suspense>
    </main>
  );
}
