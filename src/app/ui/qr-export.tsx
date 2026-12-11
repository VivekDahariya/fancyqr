"use client";

import { useEffect, useMemo, useRef } from "react";
import { qrImageFromParts } from "../../lib/pixelqr/codec.ts";
import styles from "./qr-export.module.css";

const DOWNLOAD_NAME = "fancyqr-surprise.png";

export function QrExport({ drawing, token }: { drawing: string; token: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const built = useMemo(() => qrImageFromParts(drawing, token), [drawing, token]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !built.ok) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // A copy backed by a plain ArrayBuffer, which is what ImageData wants.
    ctx.putImageData(new ImageData(new Uint8ClampedArray(built.value.data), built.value.width, built.value.height), 0, 0);
  }, [built]);

  function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = DOWNLOAD_NAME;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }, "image/png");
  }

  if (!built.ok) return <p role="alert" className="fq-error">This QR could not be built. {built.error}</p>;

  return (
    <div className={styles.layout}>
      <div className={styles.frame}>
        <canvas
          ref={canvasRef}
          width={built.value.width}
          height={built.value.height}
          aria-label="Your QR image"
          className={styles.canvas}
        />
      </div>
      <div className={styles.side}>
        <div>
          <button type="button" onClick={download} className="fq-btn fq-btn-primary">
            Download PNG
          </button>
        </div>
        <p className="fq-note">
          Send this image as a <strong>file or document</strong>, not as a photo: chat apps can shrink
          photos, which can make the QR unreadable. Anyone who has this image can open the surprise
          within the limits you set, so share it only with the person it is for.
        </p>
      </div>
    </div>
  );
}
