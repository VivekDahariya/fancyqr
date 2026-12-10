"use client";

import { PEN_MAX_PERCENT, PEN_MIN_PERCENT } from "../../lib/deck/drawing.ts";
import { ColorPicker } from "./color-picker.tsx";
import styles from "./deck-editor.module.css";

type Props = {
  color: string;
  percent: number;
  strokeCount: number;
  blocked: string | null;
  onColor: (hex: string) => void;
  onPercent: (percent: number) => void;
  onUndo: () => void;
  onClear: () => void;
  onDone: () => void;
  onCancel: () => void;
};

/** The controls shown instead of the element list while the maker is drawing on the slide. */
export function DrawPanel({ color, percent, strokeCount, blocked, onColor, onPercent, onUndo, onClear, onDone, onCancel }: Props) {
  return (
    <section className={styles.panel} aria-labelledby="draw-heading" data-testid="draw-panel">
      <h2 id="draw-heading">Draw on the slide</h2>
      <span className={styles.hint}>Draw with your finger, pen or mouse. Press Done and the drawing becomes one thing you can move, resize, turn and layer.</span>
      <ColorPicker label="Pen color" value={color} onChange={onColor} />
      <div className={styles.field}>
        <label htmlFor="pen-width">
          Pen thickness <span data-testid="pen-readout">{percent}</span>
        </label>
        <input id="pen-width" type="range" min={PEN_MIN_PERCENT} max={PEN_MAX_PERCENT} step={0.1} value={percent} onChange={(e) => onPercent(Number(e.target.value))} />
      </div>
      <span role="status" className={styles.hint} data-testid="stroke-count">
        {strokeCount === 0 ? "Nothing drawn yet." : `${strokeCount} ${strokeCount === 1 ? "stroke" : "strokes"} drawn.`}
      </span>
      {blocked ? (
        <span role="alert" className={styles.problem}>
          {blocked}
        </span>
      ) : null}
      <div className={styles.row}>
        <button type="button" onClick={onUndo} disabled={strokeCount === 0}>
          Undo last stroke
        </button>
        <button type="button" onClick={onClear} disabled={strokeCount === 0}>
          Clear
        </button>
        <button type="button" onClick={onDone}>
          {strokeCount === 0 ? "Done" : "Done, add drawing"}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}
