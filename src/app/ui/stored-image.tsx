"use client";

import { useState } from "react";
import styles from "./slide-view.module.css";

/**
 * A picture the maker uploaded, filling its box (cropped, never stretched). If it cannot be loaded -
 * the file was removed, the connection dropped - the box shows a quiet placeholder instead of a broken icon.
 * It cannot be picked up or dragged out of the page by accident.
 */
export function StoredImage({ src, lowPriority = false }: { src: string; lowPriority?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={styles.missing}>Picture unavailable</div>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a private, per-viewer file: it must not go through the public image optimizer
    <img className={styles.picture} src={src} alt="" draggable={false} decoding="async" fetchPriority={lowPriority ? "low" : "auto"} onError={() => setFailed(true)} />
  );
}
