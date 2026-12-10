"use client";

import { useRef, useState, type PointerEvent } from "react";
import type { Ratio } from "../../lib/deck/config.ts";
import { addPoint, clampPen, type PenStroke } from "../../lib/deck/drawing.ts";
import { aspectOf } from "../../lib/deck/stage.ts";
import styles from "./deck-editor.module.css";

function pathOf(points: number[]): string {
  let d = `M${points[0]} ${points[1]}`;
  // a single point still draws a dot (a zero-length line with round ends)
  if (points.length === 2) d += ` L${points[0]} ${points[1]}`;
  for (let k = 2; k < points.length; k += 2) d += ` L${points[k]} ${points[k + 1]}`;
  return d;
}

/**
 * Covers the slide while the maker is drawing. Mouse, finger and pen all draw; the page does not scroll under
 * a finger that is drawing. Reports each finished path (in slide coordinates) to the editor, which simplifies
 * and stores it. `blocked` is the reason no more can be drawn, or null.
 */
export function DrawLayer({ strokes, color, widthPercent, ratio, blocked, onPath }: { strokes: readonly PenStroke[]; color: string; widthPercent: number; ratio: Ratio; blocked: string | null; onPath: (points: number[]) => void }) {
  const aspect = aspectOf(ratio);
  const [live, setLive] = useState<number[] | null>(null);
  const liveRef = useRef<number[] | null>(null);
  const pointer = useRef<number | null>(null);

  function pointOf(e: PointerEvent<HTMLDivElement>, points: number[]): number[] {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return points;
    // A fast stroke arrives as several events at once; using them all keeps curves smooth.
    const events = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [];
    let out = points;
    for (const c of events.length > 0 ? events : [e.nativeEvent]) out = addPoint(out, (c.clientX - r.left) / r.width, (c.clientY - r.top) / r.height, aspect);
    return out;
  }

  function onDown(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || blocked !== null || pointer.current !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointer.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const first = pointOf(e, []);
    liveRef.current = first;
    setLive(first);
    e.preventDefault();
  }

  function onMove(e: PointerEvent<HTMLDivElement>) {
    if (pointer.current !== e.pointerId || liveRef.current === null) return;
    const next = pointOf(e, liveRef.current);
    if (next !== liveRef.current) {
      liveRef.current = next;
      setLive(next);
    }
  }

  function onUp(e: PointerEvent<HTMLDivElement>) {
    if (pointer.current !== e.pointerId) return;
    const done = liveRef.current !== null ? pointOf(e, liveRef.current) : null;
    pointer.current = null;
    liveRef.current = null;
    setLive(null);
    if (done && done.length >= 2) onPath(done);
  }

  function onCancel(e: PointerEvent<HTMLDivElement>) {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    liveRef.current = null;
    setLive(null);
  }

  const pen = (percent: number) => `${percent}cqw`;
  return (
    <div
      className={styles.drawLayer}
      data-testid="draw-layer"
      data-blocked={blocked !== null ? "true" : undefined}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
    >
      <svg className={styles.drawSvg} viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        {strokes.map((s, i) => (
          <path key={i} d={pathOf(s.points)} fill="none" stroke={s.color} style={{ strokeWidth: pen(s.width * 100) }} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" data-testid="draw-stroke" />
        ))}
        {live ? <path d={pathOf(live)} fill="none" stroke={color} style={{ strokeWidth: pen(clampPen(widthPercent)) }} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" data-testid="draw-live" /> : null}
      </svg>
    </div>
  );
}
