"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { TRANSITION_MS } from "../../lib/deck/config.ts";
import { saveableFiles } from "../../lib/deck/save-links.ts";
import { aspectOf, decideGesture, entranceFor, stepIndex, transitionOf, type Entrance } from "../../lib/deck/stage.ts";
import type { Deck } from "../../lib/deck/types.ts";
import styles from "./deck-viewer.module.css";
import { SlideCanvas } from "./slide-view.tsx";

/** The viewer's pictures and videos come from the ticket it was given when the surprise was opened. */
const viewerMediaSrc = (mediaId: string) => `/api/media/${mediaId}`;

const ENTRANCE_CLASS: Record<Entrance, string> = {
  fade: styles.enterFade,
  "slide-next": styles.enterSlideNext,
  "slide-prev": styles.enterSlidePrev,
  zoom: styles.enterZoom,
};

/**
 * allowDownload: the maker let viewers save the pictures and videos, so each one gets a Save link. When it is off,
 * no link is shown and the browser's own "save picture" menu is switched off on the slide. That is a polite request,
 * not a lock: a screenshot or a screen recording cannot be stopped.
 */
export function DeckViewer({ deck, allowDownload = false }: { deck: Deck; allowDownload?: boolean }) {
  // prev: the slide being left, kept on screen under the arriving one until the entrance has finished.
  const [nav, setNav] = useState<{ index: number; prev: number | null; entrance: Entrance | null }>({ index: 0, prev: null, entrance: null });
  const index = nav.index;
  const press = useRef<{ x: number; y: number; t: number; fraction: number } | null>(null);
  const count = deck.slides.length;
  const files = allowDownload ? saveableFiles(deck) : [];

  function go(direction: "next" | "prev") {
    setNav((n) => {
      const i = stepIndex(n.index, direction, count);
      if (i === n.index) return n;
      const entrance = entranceFor(transitionOf(deck), direction);
      return { index: i, prev: entrance ? n.index : null, entrance };
    });
  }

  useEffect(() => {
    if (nav.prev === null) return;
    const timer = window.setTimeout(() => setNav((n) => (n.prev === null ? n : { ...n, prev: null, entrance: null })), TRANSITION_MS + 60);
    return () => window.clearTimeout(timer);
  }, [nav]);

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
        onContextMenu={allowDownload ? undefined : (e) => e.preventDefault()}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          press.current = null;
        }}
        data-testid="stage"
        data-transition={transitionOf(deck)}
      >
        {/* Every slide is mounted and only the current one is shown, so all pictures load once, when the surprise
            opens, and moving between slides never waits for (or re-downloads) a picture. */}
        {deck.slides.map((s, i) => (
          <div
            key={i}
            className={`${styles.layer} ${i === index ? `${styles.layerTop} ${nav.entrance ? ENTRANCE_CLASS[nav.entrance] : ""}` : i === nav.prev ? styles.layerBelow : styles.layerOff}`}
            data-entering={i === index && nav.entrance ? nav.entrance : undefined}
          >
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
      {files.length > 0 ? (
        <section className={styles.save} aria-label="Save to your device">
          <ul>
            {files.map((f) => (
              <li key={f.id}>
                <a href={`/api/media/${f.id}/download`} download>
                  Save {f.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
