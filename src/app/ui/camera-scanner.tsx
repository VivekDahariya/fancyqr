"use client";

import { useEffect, useRef, useState } from "react";
import { createAgreement } from "../../lib/pixelqr/agreement.ts";
import { createFrameReader } from "./frame-reader.ts";
import styles from "./camera-scanner.module.css";

// Live camera scanning. Every frame is read inside this page (in a background worker); no picture is ever sent anywhere.
// Only when the same code has been read in two frames in a row is its secret token handed to the page, which opens
// the surprise. The camera is switched off the moment a code is accepted, when the person stops it, and when the
// page is left.

const MAX_WIDTH = 1280; // frames are shrunk to this width before reading
const TICK_MS = 110; // pause between frames; one frame is read at a time
const LOST_AFTER_MS = 600; // the outline disappears this long after the code was last seen
const LOCK_MS = 450; // how long the outline stays solid before the surprise is opened

type Corners = { points: string; width: number; height: number };

type Props = {
  onFound: (token: string, drawing: string) => void;
  onClose: () => void;
};

function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "The camera is blocked. Allow camera access for this site in your browser, or upload the QR image instead.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device. You can upload the QR image instead.";
  if (name === "NotReadableError" || name === "AbortError") return "The camera could not be started. Another app may be using it. You can upload the QR image instead.";
  return "The camera could not be started. You can upload the QR image instead.";
}

export function CameraScanner({ onFound, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onFoundRef = useRef(onFound);
  useEffect(() => {
    onFoundRef.current = onFound;
  }, [onFound]);

  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting");
  const [error, setError] = useState<string | null>(null);
  const [ratio, setRatio] = useState(4 / 3);
  const [box, setBox] = useState<Corners | null>(null);
  const [locked, setLocked] = useState(false);
  const [tip, setTip] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let disposed = false;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let busy = false;
    let lastSeen = 0;
    const reader = createFrameReader();
    const agreement = createAgreement();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    function stopCamera() {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      video!.srcObject = null;
    }

    function fail(message: string) {
      stopCamera();
      setError(message);
      setStatus("error");
    }

    async function tick() {
      if (cancelled) return;
      const v = video!;
      if (document.hidden || busy || v.readyState < 2 || !v.videoWidth || !ctx) {
        timer = window.setTimeout(tick, TICK_MS);
        return;
      }
      busy = true;
      try {
        const scale = Math.min(1, MAX_WIDTH / v.videoWidth);
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const w = frame.width;
        const h = frame.height;
        const res = await reader.read(frame);
        if (cancelled) return;
        if (res.found) {
          lastSeen = Date.now();
          setBox({ points: res.corners.map((c) => `${c.x},${c.y}`).join(" "), width: w, height: h });
          const key = agreement.push(`${res.token}\n${res.drawing}`);
          if (key !== null) {
            // Accepted: freeze the picture, show the outline solid for a moment, switch the camera off, then open.
            cancelled = true;
            v.pause();
            setLocked(true);
            window.setTimeout(() => {
              if (disposed) return;
              stopCamera();
              onFoundRef.current(res.token, res.drawing);
            }, LOCK_MS);
            return;
          }
        } else {
          agreement.push(null);
          if (Date.now() - lastSeen > LOST_AFTER_MS) setBox(null);
        }
      } catch {
        // one bad frame is not worth stopping for
      } finally {
        busy = false;
      }
      if (!cancelled) timer = window.setTimeout(tick, TICK_MS);
    }

    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        fail("Camera scanning needs a secure (https) connection and a browser that supports it. You can upload the QR image instead.");
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        video!.srcObject = s;
        await video!.play();
        if (cancelled) return;
        if (video!.videoWidth && video!.videoHeight) setRatio(video!.videoWidth / video!.videoHeight);
        setStatus("scanning");
        timer = window.setTimeout(tick, TICK_MS);
      } catch (e) {
        if (!cancelled) fail(cameraError(e));
      }
    }
    void start();

    return () => {
      cancelled = true;
      disposed = true;
      window.clearTimeout(timer);
      reader.close();
      stopCamera();
    };
  }, []);

  // Tips appear if nothing has been found for a while.
  useEffect(() => {
    if (status !== "scanning") return;
    const a = window.setTimeout(() => setTip(1), 6000);
    const b = window.setTimeout(() => setTip(2), 18000);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [status]);

  let message = "Starting the camera...";
  if (status === "scanning") {
    if (locked) message = "Got it! Opening your surprise...";
    else if (box) message = "Hold steady...";
    else if (tip === 0) message = "Hold the QR up in front of the camera.";
    else if (tip === 1) message = "Move closer: the QR should fill about half of the picture. Hold it steady.";
    else message = "Still looking. A bit more light and a flat, uncovered QR help. Or choose the QR image instead.";
  }

  return (
    <div className={styles.wrap}>
      {status === "error" ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : (
        <div className={styles.view} style={{ "--ratio": ratio } as React.CSSProperties} role="region" aria-label="Camera">
          <video ref={videoRef} className={styles.video} muted playsInline autoPlay aria-label="Camera picture" />
          <div className={styles.shade} />
          <div className={`${styles.target} ${box ? styles.targetHidden : ""}`} data-testid="scan-target">
            <span className={`${styles.corner} ${styles.tl}`} />
            <span className={`${styles.corner} ${styles.tr}`} />
            <span className={`${styles.corner} ${styles.bl}`} />
            <span className={`${styles.corner} ${styles.br}`} />
            {status === "scanning" && !box ? <span className={styles.line} data-testid="scan-line" /> : null}
          </div>
          {box ? (
            <svg className={styles.overlay} viewBox={`0 0 ${box.width} ${box.height}`} preserveAspectRatio="none" aria-hidden="true">
              <polygon points={box.points} className={`${styles.found} ${locked ? styles.locked : ""}`} data-testid="scan-outline" />
            </svg>
          ) : null}
        </div>
      )}
      <p role="status" className={styles.status}>
        {status === "error" ? "" : message}
      </p>
      <button type="button" className="fq-btn" onClick={onClose}>
        {status === "error" ? "Back" : "Stop camera"}
      </button>
    </div>
  );
}
