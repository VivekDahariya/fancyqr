"use client";

import { useRef } from "react";
import { PICTURE_ACCEPT } from "../../lib/media/client-upload.ts";
import { toGradient, toSolid } from "../../lib/deck/style.ts";
import type { Background, Deck } from "../../lib/deck/types.ts";
import { ColorPicker } from "./color-picker.tsx";
import styles from "./deck-editor.module.css";

/** The background of the current slide: one color, a gradient between two, or one of the maker's own pictures. */
export function BackgroundPanel({
  deck,
  slideIndex,
  onBackground,
  onBackgroundAll,
  onPickPicture,
  uploading,
  pictureError,
}: {
  deck: Deck;
  slideIndex: number;
  onBackground: (bg: Background) => void;
  onBackgroundAll: (bg: Background) => void;
  onPickPicture: (file: File) => void;
  uploading: "picture" | "video" | null;
  pictureError: string | null;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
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
        <button type="button" aria-pressed={bg.kind === "image"} disabled={uploading !== null} onClick={() => fileInput.current?.click()}>
          {uploading === "picture" ? "Uploading..." : bg.kind === "image" ? "Change picture" : "Picture"}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept={PICTURE_ACCEPT}
          hidden
          aria-label="Choose a background picture"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so choosing the same file again still counts
            if (file) onPickPicture(file);
          }}
        />
      </div>
      {pictureError ? <p role="alert" className={styles.problem} data-testid="background-error">{pictureError}</p> : null}
      {bg.kind === "image" ? (
        <span className={styles.hint}>This slide uses your picture as its background. It is cropped to fill the slide, never stretched. Pick One color or Gradient to go back.</span>
      ) : bg.kind === "solid" ? (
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
