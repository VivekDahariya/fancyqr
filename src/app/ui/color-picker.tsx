"use client";

import { PALETTE, normaliseColor } from "../../lib/deck/style.ts";
import styles from "./deck-editor.module.css";

/** Sixteen curated colors plus one custom color. `label` names the thing being colored ("Text color"). */
export function ColorPicker({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const current = normaliseColor(value) ?? "#000000";
  return (
    <div className={styles.colorField} role="group" aria-label={label}>
      <span className={styles.hint} aria-hidden="true">
        {label}
      </span>
      <div className={styles.swatches}>
        {PALETTE.map((c) => (
          <button
            key={c.hex}
            type="button"
            className={styles.swatch}
            style={{ background: c.hex }}
            aria-label={`${label}: ${c.name}`}
            aria-pressed={current === c.hex}
            title={c.name}
            onClick={() => onChange(c.hex)}
          />
        ))}
        <label className={styles.customColor}>
          <span>Custom</span>
          <input type="color" value={current} aria-label={`${label}: custom color`} onChange={(e) => onChange(e.target.value)} />
        </label>
      </div>
    </div>
  );
}
