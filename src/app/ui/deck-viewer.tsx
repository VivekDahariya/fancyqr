"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { LINE_SHAPES } from "../../lib/deck/config.ts";
import { shapeParts } from "../../lib/deck/shapes.ts";
import { FONT_STACKS, aspectOf, decideGesture, emojiSizeCqw, slideBackgroundCss, stepIndex } from "../../lib/deck/stage.ts";
import type { Deck, DeckElement } from "../../lib/deck/types.ts";
import styles from "./deck-viewer.module.css";

// Everything here is built from the validated deck as React elements: text is only ever text, and
// colors, fonts and numbers have already been restricted by the validator.

function ElementView({ el, deck }: { el: DeckElement; deck: Deck }) {
  const box: CSSProperties = {
    left: `${el.x * 100}%`,
    top: `${el.y * 100}%`,
    width: `${el.w * 100}%`,
    height: `${el.h * 100}%`,
    transform: el.rotation === 0 ? undefined : `rotate(${el.rotation}deg)`,
  };

  switch (el.type) {
    case "text":
      return (
        <div className={styles.element} style={box}>
          <div
            className={styles.text}
            style={{
              fontFamily: FONT_STACKS[el.font],
              fontSize: `${el.size * 100}cqw`,
              color: el.color,
              fontWeight: el.bold ? 700 : 400,
              fontStyle: el.italic ? "italic" : "normal",
              textAlign: el.align,
            }}
          >
            {el.text}
          </div>
        </div>
      );

    case "emoji":
      return (
        <div className={styles.element} style={box}>
          <div className={styles.emoji} style={{ fontSize: `${emojiSizeCqw(el.w, el.h, deck.ratio)}cqw` }}>
            {el.emoji}
          </div>
        </div>
      );

    case "shape": {
      const lineLike = LINE_SHAPES.includes(el.shape);
      const common = {
        fill: lineLike || el.fill === null ? "none" : el.fill,
        stroke: el.stroke ?? "none",
        style: { strokeWidth: `${el.strokeWidth * 100}cqw` } as CSSProperties,
        vectorEffect: "non-scaling-stroke" as const,
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
      };
      return (
        <div className={styles.element} style={box}>
          <svg className={styles.svg} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {shapeParts(el.shape).map((p, i) => {
              if (p.tag === "rect") return <rect key={i} x={p.x} y={p.y} width={p.width} height={p.height} {...common} />;
              if (p.tag === "ellipse") return <ellipse key={i} cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} {...common} />;
              if (p.tag === "polygon") return <polygon key={i} points={p.points} {...common} />;
              return <path key={i} d={p.d} {...common} />;
            })}
          </svg>
        </div>
      );
    }

    case "draw":
      return (
        <div className={styles.element} style={box}>
          <svg className={styles.svg} viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            {el.strokes.map((s, i) => {
              let d = `M${s.points[0]} ${s.points[1]}`;
              // a single point still draws a dot (a zero-length line with round ends)
              if (s.points.length === 2) d += ` L${s.points[0]} ${s.points[1]}`;
              for (let k = 2; k < s.points.length; k += 2) d += ` L${s.points[k]} ${s.points[k + 1]}`;
              return (
                <path
                  key={i}
                  d={d}
                  fill="none"
                  stroke={s.color}
                  style={{ strokeWidth: `${s.width * el.w * 100}cqw` }}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}
          </svg>
        </div>
      );

    case "image":
    case "video":
      // Uploaded files are shown from a later step on; until then a quiet placeholder keeps the layout.
      return (
        <div className={styles.element} style={box}>
          <div className={styles.missing}>{el.type === "image" ? "Image" : "Video"}</div>
        </div>
      );
  }
}

export function DeckViewer({ deck }: { deck: Deck }) {
  const [index, setIndex] = useState(0);
  const press = useRef<{ x: number; y: number; t: number; fraction: number } | null>(null);
  const count = deck.slides.length;
  const slide = deck.slides[index];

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
        <div key={index} className={styles.slide} style={{ background: slideBackgroundCss(slide.background) }} data-testid="slide">
          {slide.elements.map((el) => (
            <ElementView key={el.id} el={el} deck={deck} />
          ))}
        </div>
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
