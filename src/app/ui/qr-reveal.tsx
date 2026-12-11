"use client";

import { useEffect, useRef } from "react";
import { PALETTE } from "../../lib/pixelqr/palette.ts";
import { CELLS, EXIT_MS, SIDE, drawingCells, easeOutBack, exitProgress, introProgress } from "../../lib/pixelqr/reveal.ts";
import styles from "./qr-reveal.module.css";

// Draws the scanned code's own drawing, cell by cell, while the surprise is being opened. Purely visual: it reads the
// drawing the page already decoded and sends nothing anywhere. With "reduce motion" on, the drawing just appears
// whole and leaves with a short pause instead of a dissolve.

type Props = {
  drawing: string;
  /** Becomes true when the surprise is ready: the drawing dissolves, then onLeft is called once. */
  leaving: boolean;
  onLeft: () => void;
};

export function QrReveal({ drawing, leaving, onLeft }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const leavingRef = useRef(leaving);
  const leaveStart = useRef<number | null>(null);
  const onLeftRef = useRef(onLeft);
  useEffect(() => {
    onLeftRef.current = onLeft;
  }, [onLeft]);
  useEffect(() => {
    leavingRef.current = leaving;
    if (leaving && leaveStart.current === null) leaveStart.current = performance.now();
  }, [leaving]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const cells = drawingCells(drawing);
    if (!canvas || !cells) {
      // Nothing to show: leave as soon as asked.
      const wait = window.setInterval(() => {
        if (leavingRef.current) {
          window.clearInterval(wait);
          onLeftRef.current();
        }
      }, 50);
      return () => window.clearInterval(wait);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const px = Math.max(64, Math.round(canvas.getBoundingClientRect().width * Math.min(window.devicePixelRatio || 1, 2)));
    canvas.width = px;
    canvas.height = px;
    const cs = px / SIDE;
    const colors = PALETTE.map(([r, g, b]) => `rgb(${r}, ${g}, ${b})`);
    const start = performance.now();
    let frame = 0;
    let finished = false;

    function paint(now: number) {
      const c = ctx!;
      c.clearRect(0, 0, px, px);
      const t = now - start;
      const te = leaveStart.current === null ? -1 : now - leaveStart.current;
      for (let i = 0; i < CELLS; i++) {
        let scale = still ? 1 : easeOutBack(introProgress(i, t));
        let alpha = 1;
        if (te >= 0 && !still) {
          const p = exitProgress(i, te);
          scale *= 1 + 0.5 * p;
          alpha = 1 - p;
        }
        if (scale <= 0 || alpha <= 0) continue;
        const cx = ((i % SIDE) + 0.5) * cs;
        const cy = (Math.floor(i / SIDE) + 0.5) * cs;
        const half = (cs / 2) * scale;
        c.globalAlpha = alpha;
        c.fillStyle = colors[cells![i]];
        c.fillRect(cx - half, cy - half, half * 2, half * 2);
      }
      c.globalAlpha = 1;
    }

    function loop(now: number) {
      paint(now);
      if (leaveStart.current !== null && now - leaveStart.current >= (still ? 150 : EXIT_MS)) {
        if (!finished) {
          finished = true;
          onLeftRef.current();
        }
        return;
      }
      frame = requestAnimationFrame(loop);
    }
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [drawing]);

  return (
    <div className={styles.reveal}>
      <canvas ref={canvasRef} className={styles.canvas} data-testid="qr-reveal" aria-hidden="true" />
      <p role="status">Opening...</p>
    </div>
  );
}
