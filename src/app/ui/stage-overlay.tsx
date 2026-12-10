import type { Slide } from "../../lib/deck/types.ts";
import styles from "./deck-editor.module.css";
import { boxStyle } from "./slide-view.tsx";

/**
 * A transparent layer over the stage that picks elements. Each hit area has exactly the box of its
 * element, in the same order, so the topmost element under the pointer is the one that is chosen.
 * Choosing by keyboard is done from the elements list, so this layer is hidden from assistive tech.
 */
export function StageOverlay({ slide, selectedId, onSelect }: { slide: Slide; selectedId: string | null; onSelect: (id: string | null) => void }) {
  return (
    <div className={styles.overlay} aria-hidden="true" onPointerDown={() => onSelect(null)} data-testid="overlay">
      {slide.elements.map((el) => (
        <div
          key={el.id}
          className={el.id === selectedId ? `${styles.hit} ${styles.hitSelected}` : styles.hit}
          style={boxStyle(el)}
          data-element-id={el.id}
          data-selected={el.id === selectedId ? "true" : undefined}
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelect(el.id);
          }}
        />
      ))}
    </div>
  );
}
