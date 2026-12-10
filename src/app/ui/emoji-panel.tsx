"use client";

import { useState } from "react";
import { EMOJI_GROUPS, isValidEmoji } from "../../lib/deck/objects.ts";
import type { EmojiElement } from "../../lib/deck/types.ts";
import styles from "./deck-editor.module.css";

/** Pick which emoji the selected sticker shows, or type or paste any single emoji. */
export function EmojiPanel({ el, onEmoji }: { el: EmojiElement; onEmoji: (emoji: string) => void }) {
  const [typed, setTyped] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  function applyTyped() {
    const value = typed.trim();
    if (!isValidEmoji(value)) {
      setMessage("Type or paste exactly one emoji.");
      return;
    }
    setMessage(null);
    setTyped("");
    onEmoji(value);
  }

  return (
    <div className={styles.styleGroup} role="group" aria-label="Emoji">
      {EMOJI_GROUPS.map((g) => (
        <div key={g.name} className={styles.field}>
          <span className={styles.hint}>{g.name}</span>
          <div className={styles.emojiGrid}>
            {g.emoji.map((e) => (
              <button key={e} type="button" className={styles.emojiButton} aria-label={`Emoji ${e}`} aria-pressed={el.emoji === e} onClick={() => onEmoji(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className={styles.field}>
        <label htmlFor="emoji-typed">Any other emoji</label>
        <div className={styles.row}>
          <input
            id="emoji-typed"
            type="text"
            value={typed}
            maxLength={32}
            autoComplete="off"
            onChange={(e) => {
              setTyped(e.target.value);
              setMessage(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyTyped();
              }
            }}
          />
          <button type="button" onClick={applyTyped}>
            Use this emoji
          </button>
        </div>
        {message ? (
          <span className={styles.problem} role="status">
            {message}
          </span>
        ) : null}
      </div>
    </div>
  );
}
