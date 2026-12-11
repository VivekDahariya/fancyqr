"use client";

import { useState } from "react";
import { DrawingBoard } from "./drawing-board.tsx";

/** Hidden until asked for, so nobody replaces a QR they only meant to download. */
export function ReplaceQr({ surpriseId }: { surpriseId: string }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <p>
        <button type="button" onClick={() => setOpen(true)} className="fq-btn fq-btn-small">
          Replace this QR with a new one
        </button>
      </p>
    );
  }
  return (
    <section aria-label="Replace the QR" className="fq-card">
      <h3>Replace this QR</h3>
      <p>
        Draw a new picture. The new QR gets a new secret, so the QR you have now stops working the moment you replace it,
        and the views and devices used so far start again. Anyone who only has the old image can no longer open it.
      </p>
      <DrawingBoard surpriseId={surpriseId} mode="replace" />
      <p>
        <button type="button" onClick={() => setOpen(false)} className="fq-btn fq-btn-small">
          Cancel
        </button>
      </p>
    </section>
  );
}
