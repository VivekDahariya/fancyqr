"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./deck-editor.module.css";

type Key = "animation" | "shape" | "background";

const ITEMS: { key: Key; label: string }[] = [
  { key: "animation", label: "Slide animation" },
  { key: "shape", label: "Slide shape" },
  { key: "background", label: "Slide background" },
];

/**
 * Three buttons, and the one that is pressed opens its controls in a small panel beside them (like the panels in Keynote).
 * Only one is open at a time. Escape, pressing the button again, Close, or pressing anywhere else closes it.
 */
export function SlideSettings({ disabled, animation, shape, background }: { disabled: boolean; animation: ReactNode; shape: ReactNode; background: ReactNode }) {
  const [open, setOpen] = useState<Key | null>(null);
  const root = useRef<HTMLElement>(null);
  const buttons = useRef<Partial<Record<Key, HTMLButtonElement | null>>>({});
  // While the maker is drawing nothing here can change, so nothing stays open.
  const shown = disabled ? null : open;

  useEffect(() => {
    if (shown === null) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && e.target instanceof Node && !root.current.contains(e.target)) setOpen(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [shown]);

  const content: Record<Key, ReactNode> = { animation, shape, background };
  const close = () => {
    if (shown) buttons.current[shown]?.focus();
    setOpen(null);
  };

  return (
    <section
      ref={root}
      className={`${styles.panel} ${styles.settings}`}
      aria-labelledby="settings-heading"
      onKeyDown={(e) => {
        if (e.key === "Escape" && shown) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <h2 id="settings-heading">Slide settings</h2>
      <div className={styles.toolGroup}>
        {ITEMS.map((item) => (
          <button
            key={item.key}
            ref={(el) => {
              buttons.current[item.key] = el;
            }}
            type="button"
            className={styles.settingsButton}
            aria-expanded={shown === item.key}
            aria-controls={shown === item.key ? `popover-${item.key}` : undefined}
            onClick={() => setOpen(shown === item.key ? null : item.key)}
          >
            {item.label}
            <span aria-hidden="true" className={styles.chev}>
              {"▸"}
            </span>
          </button>
        ))}
      </div>
      {shown ? (
        <div id={`popover-${shown}`} role="group" aria-label={ITEMS.find((i) => i.key === shown)?.label} className={styles.popover}>
          <button type="button" className={styles.popClose} onClick={close}>
            Close
          </button>
          {content[shown]}
        </div>
      ) : null}
    </section>
  );
}
