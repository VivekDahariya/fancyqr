"use client";

import { toGradient, toSolid } from "../../lib/deck/style.ts";
import type { Background, Deck } from "../../lib/deck/types.ts";
import { ColorPicker } from "./color-picker.tsx";
import styles from "./deck-editor.module.css";

/** The background of the current slide: one color or a gradient between two. */
export function BackgroundPanel({
  deck,
  slideIndex,
  onBackground,
  onBackgroundAll,
}: {
  deck: Deck;
  slideIndex: number;
  onBackground: (bg: Background) => void;
  onBackgroundAll: (bg: Background) => void;
}) {
  const bg = deck.slides[slideIndex].background;
  const allSame = deck.slides.every((s) => JSON.stringify(s.background) === JSON.stringify(bg));
  return (
    <section className={styles.panel} aria-labelledby="background-heading">
      <h2 id="background-heading">Slide background</h2>
      <div className={styles.segment} role="group" aria-label="Background type">
        <button type="button" aria-pressed={bg.kind === "solid"} onClick={() => bg.kind !== "solid" && onBackground(toSolid(bg))}>
          One color
        </button>
        <button type="button" aria-pressed={bg.kind === "gradient"} onClick={() => bg.kind !== "gradient" && onBackground(toGradient(bg))}>
          Gradient
        </button>
      </div>
      {bg.kind === "solid" ? (
        <ColorPicker label="Background color" value={bg.color} onChange={(color) => onBackground({ kind: "solid", color })} />
      ) : (
        <>
          <ColorPicker label="Gradient start" value={bg.from} onChange={(from) => onBackground({ ...bg, from })} />
          <ColorPicker label="Gradient end" value={bg.to} onChange={(to) => onBackground({ ...bg, to })} />
          <div className={styles.field}>
            <label htmlFor="bg-angle">
              Direction <span data-testid="angle-readout">{bg.angle}</span>°
            </label>
            <input id="bg-angle" type="range" min={0} max={360} step={15} value={bg.angle} onChange={(e) => onBackground({ ...bg, angle: Number(e.target.value) })} />
          </div>
        </>
      )}
      {deck.slides.length > 1 ? (
        <div className={styles.row}>
          <button type="button" disabled={allSame} onClick={() => onBackgroundAll(bg)}>
            Use this background on all slides
          </button>
        </div>
      ) : null}
    </section>
  );
}
