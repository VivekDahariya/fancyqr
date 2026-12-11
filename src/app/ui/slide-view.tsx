import type { CSSProperties } from "react";
import { LINE_SHAPES } from "../../lib/deck/config.ts";
import { shapeParts } from "../../lib/deck/shapes.ts";
import { FONT_STACKS, emojiSizeCqw, slideBackgroundCss } from "../../lib/deck/stage.ts";
import type { Deck, DeckElement, Slide } from "../../lib/deck/types.ts";
import "./fonts.ts";
import styles from "./slide-view.module.css";
import { StoredImage } from "./stored-image.tsx";
import { StoredVideo } from "./stored-video.tsx";

// Everything here is built from the validated deck as React elements: text is only ever text, and
// colors, fonts and numbers have already been restricted by the validator.

/** Where an element sits on the stage. The editor's selection layer uses the same box, so they always line up. */
export function boxStyle(el: DeckElement): CSSProperties {
  return {
    left: `${el.x * 100}%`,
    top: `${el.y * 100}%`,
    width: `${el.w * 100}%`,
    height: `${el.h * 100}%`,
    transform: el.rotation === 0 ? undefined : `rotate(${el.rotation}deg)`,
  };
}

/** Where an uploaded file is loaded from. Given by whoever shows the slide: the editor and the viewer each have their own way in. */
export type MediaSrc = (mediaId: string) => string;

function ElementView({ el, deck, mediaSrc, lowPriority, playable }: { el: DeckElement; deck: Deck; mediaSrc?: MediaSrc; lowPriority: boolean; playable: boolean }) {
  const box = boxStyle(el);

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
      // Without a way to load files (a template preview, say) a quiet placeholder keeps the layout.
      return (
        <div className={styles.element} style={box}>
          {mediaSrc ? <StoredImage src={mediaSrc(el.mediaId)} lowPriority={lowPriority} /> : <div className={styles.missing}>Picture</div>}
        </div>
      );

    case "video":
      // Without a way to load files (a template preview, say) a quiet placeholder keeps the layout.
      return (
        <div className={styles.element} style={box}>
          {mediaSrc ? <StoredVideo src={mediaSrc(el.mediaId)} active={!lowPriority} playable={playable} /> : <div className={styles.missing}>Video</div>}
        </div>
      );
  }
}

/**
 * One slide, drawn at whatever size its parent gives it. The parent must be a positioned box with
 * "container-type: size", because every size inside is in container units. Used by the viewer and
 * by the editor, so what the maker sees is what the viewer gets.
 */
/**
 * lowPriority: this slide is not showing (it is loaded ahead of time), so what the visible slide needs comes first
 * and its videos are stopped. playable: videos get a play button (the viewer); otherwise they only show their first frame.
 */
export function SlideCanvas({ deck, slide, mediaSrc, lowPriority = false, playable = false }: { deck: Deck; slide: Slide; mediaSrc?: MediaSrc; lowPriority?: boolean; playable?: boolean }) {
  return (
    <div className={styles.slide} style={{ background: slideBackgroundCss(slide.background) }} data-testid="slide">
      {/* A picture background sits behind every element. Without a way to load files (a template preview) the plain backdrop stays. */}
      {slide.background.kind === "image" && mediaSrc ? (
        <div className={styles.backdrop} data-testid="slide-backdrop">
          <StoredImage src={mediaSrc(slide.background.mediaId)} lowPriority={lowPriority} />
        </div>
      ) : null}
      {slide.elements.map((el) => (
        <ElementView key={el.id} el={el} deck={deck} mediaSrc={mediaSrc} lowPriority={lowPriority} playable={playable} />
      ))}
    </div>
  );
}
