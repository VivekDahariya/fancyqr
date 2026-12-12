"use client";

import { useState } from "react";
import { openByQrAction, type OpenedSurprise } from "../actions/scan.ts";
import { partsFromPhoto } from "../../lib/pixelqr/codec.ts";
import { fitWithin } from "../../lib/pixelqr/fit.ts";
import { CameraScanner } from "./camera-scanner.tsx";
import { holdRemaining } from "../../lib/pixelqr/reveal.ts";
import { DeckViewer } from "./deck-viewer.tsx";
import { QrReveal } from "./qr-reveal.tsx";
import scanStyles from "./qr-scanner.module.css";
import styles from "./qr-reveal.module.css";

// Big photos are shrunk before they are read into memory. A QR cell stays far above the decoder's
// minimum size even for a 16-megapixel photo.
const MAX_PIXELS = 16_000_000;

type Phase =
  | { kind: "idle" }
  | { kind: "camera" }
  | { kind: "reading" }
  | { kind: "opening"; drawing: string }
  | { kind: "closing"; drawing: string; surprise: OpenedSurprise }
  | { kind: "error"; message: string }
  | { kind: "opened"; surprise: OpenedSurprise };

function nextFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function QrScanner() {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const busy = phase.kind === "reading" || phase.kind === "opening" || phase.kind === "closing";

  async function handleFile(file: File) {
    setPhase({ kind: "reading" });
    await nextFrame(); // let "Reading..." show before the decoder keeps the page busy
    let token: string;
    let drawing: string;
    try {
      const bitmap = await createImageBitmap(file);
      const size = fitWithin(bitmap.width, bitmap.height, MAX_PIXELS);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no canvas");
      ctx.fillStyle = "#ffffff"; // see-through pixels count as white
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      bitmap.close();
      // A picture of just the code is read straight away; a photo or screenshot has the code searched for first.
      const parts = partsFromPhoto(ctx.getImageData(0, 0, size.width, size.height));
      if (!parts.ok) {
        setPhase({ kind: "error", message: parts.error });
        return;
      }
      token = parts.value.token;
      drawing = parts.value.drawing;
    } catch {
      setPhase({ kind: "error", message: "That file could not be read as an image." });
      return;
    }

    await openSurprise(token, drawing);
  }

  async function openSurprise(token: string, drawing: string) {
    const startedAt = Date.now();
    setPhase({ kind: "opening", drawing });
    try {
      const result = await openByQrAction(token, drawing);
      if (result.status !== "ok") {
        setPhase({ kind: "error", message: result.message });
        return;
      }
      // The scanned drawing stays on screen for a moment so the animation can finish, then it dissolves.
      await new Promise((resolve) => setTimeout(resolve, holdRemaining(Date.now() - startedAt)));
      setPhase({ kind: "closing", drawing, surprise: result.surprise });
    } catch {
      setPhase({ kind: "error", message: "Something went wrong. Please try again." });
    }
  }

  if (phase.kind === "opening" || phase.kind === "closing") {
    return (
      <QrReveal
        drawing={phase.drawing}
        leaving={phase.kind === "closing"}
        onLeft={() => {
          if (phase.kind === "closing") setPhase({ kind: "opened", surprise: phase.surprise });
        }}
      />
    );
  }

  if (phase.kind === "opened") {
    const s = phase.surprise;
    return (
      <article className={styles.enter}>
        {s.deck ? (
          <DeckViewer deck={s.deck} allowDownload={s.allowDownload} />
        ) : (
          <>
            <h2>{s.title}</h2>
            {s.textBody ? <p style={{ whiteSpace: "pre-wrap" }}>{s.textBody}</p> : null}
          </>
        )}
        <p className={scanStyles.again}>
          <button type="button" className="fq-btn" onClick={() => setPhase({ kind: "idle" })}>
            Scan another QR
          </button>
        </p>
      </article>
    );
  }

  if (phase.kind === "camera") {
    return (
      <CameraScanner
        onFound={(token, drawing) => void openSurprise(token, drawing)}
        onClose={() => setPhase({ kind: "idle" })}
      />
    );
  }

  return (
    <div className={scanStyles.scan}>
      <p className={scanStyles.intro}>Someone made you a surprise. Show us the key and it opens.</p>
      <div className={scanStyles.option}>
        <button type="button" className="fq-btn fq-btn-primary" disabled={busy} onClick={() => setPhase({ kind: "camera" })}>
          Scan with camera
        </button>
        <p className={scanStyles.caption}>Hold the QR up to your camera.</p>
      </div>
      <div className={scanStyles.option}>
        <label htmlFor="qr-file">QR image: </label>
        <input
          id="qr-file"
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // choosing the same file again must work too
            if (file) void handleFile(file);
          }}
        />
        <p className={scanStyles.caption}>Got it as a picture? Choose the file you were sent.</p>
      </div>
      {phase.kind === "reading" ? <p role="status">Reading the image...</p> : null}
      {phase.kind === "error" ? <p role="alert" className="fq-error">{phase.message}</p> : null}
      <p className={scanStyles.fine}>
        Each time a surprise opens, one of its views is used. Your picture is read right here in your browser; only the
        secret code inside it is sent to our server.
      </p>
    </div>
  );
}
