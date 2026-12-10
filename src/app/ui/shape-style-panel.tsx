"use client";

import { GEOMETRY } from "../../lib/deck/config.ts";
import { BORDER_MAX_PERCENT, BORDER_MIN_PERCENT, DEFAULT_FILL, DEFAULT_LINE, SHAPE_LABELS, isLineShape, type ShapeStyle } from "../../lib/deck/objects.ts";
import type { ShapeElement } from "../../lib/deck/types.ts";
import { ColorPicker } from "./color-picker.tsx";
import styles from "./deck-editor.module.css";

/** Fill, border color and border width of the selected shape. A line or arrow is all border. */
export function ShapeStylePanel({ el, onStyle }: { el: ShapeElement; onStyle: (patch: Partial<ShapeStyle>) => void }) {
  const line = isLineShape(el.shape);
  const percent = Math.round(el.strokeWidth * 1000) / 10;
  const slider = (
    <div className={styles.field}>
      <label htmlFor="shape-width">
        {line ? "Thickness" : "Border width"} <span data-testid="border-readout">{percent}</span>
      </label>
      <input
        id="shape-width"
        type="range"
        min={BORDER_MIN_PERCENT}
        max={BORDER_MAX_PERCENT}
        step={0.1}
        value={Math.min(BORDER_MAX_PERCENT, Math.max(BORDER_MIN_PERCENT, percent))}
        onChange={(e) => onStyle({ strokeWidth: Math.min(GEOMETRY.shapeStrokeMax, Number(e.target.value) / 100) })}
      />
    </div>
  );

  if (line) {
    return (
      <div className={styles.styleGroup} role="group" aria-label={`${SHAPE_LABELS[el.shape]} style`}>
        <ColorPicker label="Line color" value={el.stroke ?? DEFAULT_LINE} onChange={(stroke) => onStyle({ stroke })} />
        {slider}
      </div>
    );
  }

  const noFill = el.fill === null;
  const noBorder = el.stroke === null || el.strokeWidth <= 0;
  return (
    <div className={styles.styleGroup} role="group" aria-label={`${SHAPE_LABELS[el.shape]} style`}>
      {noFill ? null : <ColorPicker label="Fill color" value={el.fill ?? DEFAULT_FILL} onChange={(fill) => onStyle({ fill })} />}
      <div className={styles.row}>
        <button type="button" aria-pressed={noFill} disabled={!noFill && noBorder} onClick={() => onStyle({ fill: noFill ? DEFAULT_FILL : null })}>
          No fill
        </button>
      </div>
      {noBorder ? null : <ColorPicker label="Border color" value={el.stroke ?? DEFAULT_LINE} onChange={(stroke) => onStyle({ stroke })} />}
      <div className={styles.row}>
        <button
          type="button"
          aria-pressed={noBorder}
          disabled={!noBorder && noFill}
          onClick={() => onStyle(noBorder ? { stroke: DEFAULT_LINE, strokeWidth: el.strokeWidth > 0 ? el.strokeWidth : 0.01 } : { stroke: null })}
        >
          No border
        </button>
      </div>
      {noBorder ? null : slider}
    </div>
  );
}
