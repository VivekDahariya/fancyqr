"use client";

import { ALIGNS, FONT_IDS, GEOMETRY, type Align, type FontId } from "../../lib/deck/config.ts";
import { FONT_NAMES, SIZE_MAX_PERCENT, SIZE_MIN_PERCENT, type TextStyle } from "../../lib/deck/style.ts";
import type { TextElement } from "../../lib/deck/types.ts";
import { ColorPicker } from "./color-picker.tsx";
import styles from "./deck-editor.module.css";

const ALIGN_LABELS: Record<Align, string> = { left: "Left", center: "Center", right: "Right" };

/** Font, size, color, bold, italic and alignment of the selected text box. */
export function TextStylePanel({ el, onStyle }: { el: TextElement; onStyle: (patch: Partial<TextStyle>) => void }) {
  const percent = Math.round(el.size * 1000) / 10;
  return (
    <div className={styles.styleGroup} role="group" aria-label="Text style">
      <div className={styles.field}>
        <label htmlFor="text-font">Font</label>
        <select id="text-font" value={el.font} onChange={(e) => onStyle({ font: e.target.value as FontId })}>
          {FONT_IDS.map((f) => (
            <option key={f} value={f}>
              {FONT_NAMES[f]}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.field}>
        <label htmlFor="text-size">
          Size <span data-testid="size-readout">{percent}</span>
        </label>
        <input
          id="text-size"
          type="range"
          min={SIZE_MIN_PERCENT}
          max={SIZE_MAX_PERCENT}
          step={0.5}
          value={Math.min(SIZE_MAX_PERCENT, Math.max(SIZE_MIN_PERCENT, percent))}
          onChange={(e) => onStyle({ size: Math.min(GEOMETRY.fontSizeMax, Math.max(GEOMETRY.fontSizeMin, Number(e.target.value) / 100)) })}
        />
        <span className={styles.hint}>If text is cut off, make the box taller.</span>
      </div>

      <ColorPicker label="Text color" value={el.color} onChange={(color) => onStyle({ color })} />

      <div className={styles.segment} role="group" aria-label="Emphasis and alignment">
        <button type="button" aria-pressed={el.bold} onClick={() => onStyle({ bold: !el.bold })}>
          Bold
        </button>
        <button type="button" aria-pressed={el.italic} onClick={() => onStyle({ italic: !el.italic })}>
          Italic
        </button>
        {ALIGNS.map((a) => (
          <button key={a} type="button" aria-pressed={el.align === a} onClick={() => onStyle({ align: a })}>
            {ALIGN_LABELS[a]}
          </button>
        ))}
      </div>
    </div>
  );
}
