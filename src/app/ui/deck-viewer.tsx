"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { aspectOf, decideGesture, stepIndex } from "../../lib/deck/stage.ts";
import type { Deck } from "../../lib/deck/types.ts";
import styles from "./deck-viewer.module.css";
import { SlideCanvas } from "./slide-view.tsx";

/** The viewer's pictures and videos come from the ticket it was given when the surprise was opened. */
const viewerMediaSrc = (mediaId: string) => `/api/media/${mediaId}`;

export function DeckViewer({ deck }: { deck: Deck }) {
  const [index, setIndex] = useState(0);
  const press = useRef<{ x: number; y: number; t: number; fraction: number } | null>(null);
  const count = deck.slides.length;

  function go(direction: "next" | "prev") {
    setIndex((i) => stepIndex(i, direction, count));
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    press.current = { x: e.clientX, y: e.clientY, t: Date.now(), fraction: rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5 };
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const start = press.current;
    press.current = null;
    if (!start) return;
    const g = decideGesture({ dx: e.clientX - start.x, dy: e.clientY - start.y, elapsedMs: Date.now() - start.t, startFraction: start.fraction });
    if (g) go(g);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowRight") go("next");
    else if (e.key === "ArrowLeft") go("prev");
  }

  return (
    <div className={styles.viewer}>
      <div
        className={styles.stage}
        style={{ "--ar": aspectOf(deck.ratio) } as CSSProperties}
        role="group"
        aria-roledescription="carousel"
        aria-label="Surprise slides"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          press.current = null;
        }}
        data-testid="stage"
      >
        {/* Every slide is mounted and only the current one is shown, so all pictures load once, when the surprise
            opens, and moving between slides never waits for (or re-downloads) a picture. */}
        {deck.slides.map((s, i) => (
          <div key={i} style={{ display: i === index ? "contents" : "none" }}>
            <SlideCanvas deck={deck} slide={s} mediaSrc={viewerMediaSrc} lowPriority={i !== index} playable />
          </div>
        ))}
      </div>
      {count > 1 ? (
        <div className={styles.nav}>
          <button type="button" onClick={() => go("prev")} disabled={index === 0} aria-label="Previous slide">
            ‹
          </button>
          <div className={styles.dots} aria-hidden="true">
            {deck.slides.map((_, i) => (
              <span key={i} className={i === index ? `${styles.dot} ${styles.dotActive}` : styles.dot} />
            ))}
          </div>
          <span role="status">
            Slide {index + 1} of {count}
          </span>
          <button type="button" onClick={() => go("next")} disabled={index === count - 1} aria-label="Next slide">
            ›
          </button>
        </div>
      ) : null}
    </div>
  );
}
