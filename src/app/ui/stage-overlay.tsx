"use client";

import { useRef, type PointerEvent } from "react";
import { HANDLES, boxOf, moveBox, resizeBox, rotateBox, type Box, type Handle } from "../../lib/deck/geometry.ts";
import type { DeckElement, Slide } from "../../lib/deck/types.ts";
import styles from "./deck-editor.module.css";
import { boxStyle } from "./slide-view.tsx";

/** How far the pointer must travel before a press on an element turns into a drag (so a plain click never changes anything). */
const DRAG_START_PX = 3;

type Drag = {
  id: string;
  mode: "move" | "rotate" | Handle;
  pointerId: number;
  start: Box;
  x0: number;
  y0: number;
  left: number;
  top: number;
  width: number;
  height: number;
  active: boolean;
};

/**
 * A transparent layer over the stage that picks elements and, for the selected one, moves, resizes and
 * rotates it by dragging. Each hit area has exactly the box of its element, in the same order, so the topmost
 * element under the pointer is the one that is chosen. The same changes are available as buttons in the panel
 * (and picking is done from the elements list), so this layer is hidden from assistive tech.
 */
export function StageOverlay({
  slide,
  selectedId,
  onSelect,
  onGeometry,
}: {
  slide: Slide;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onGeometry: (id: string, box: Box) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  function begin(e: PointerEvent<HTMLElement>, el: DeckElement, mode: Drag["mode"]) {
    const rect = layer.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capturing is a convenience only: without it the drag still works while the pointer stays over the layer.
    }
    drag.current = { id: el.id, mode, pointerId: e.pointerId, start: boxOf(el), x0: e.clientX, y0: e.clientY, left: rect.left, top: rect.top, width: rect.width, height: rect.height, active: false };
  }

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.active) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      d.active = true;
    }
    const stage = { width: d.width, height: d.height };
    if (d.mode === "move") onGeometry(d.id, moveBox(d.start, dx, dy, stage));
    else if (d.mode === "rotate") onGeometry(d.id, rotateBox(d.start, { x: d.x0 - d.left, y: d.y0 - d.top }, { x: e.clientX - d.left, y: e.clientY - d.top }, stage, e.shiftKey));
    else onGeometry(d.id, resizeBox(d.start, d.mode, dx, dy, stage));
  }

  function onEnd(e: PointerEvent<HTMLDivElement>) {
    if (drag.current && drag.current.pointerId === e.pointerId) drag.current = null;
  }

  return (
    <div
      ref={layer}
      className={styles.overlay}
      aria-hidden="true"
      onPointerDown={() => onSelect(null)}
      onPointerMove={onMove}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      data-testid="overlay"
    >
      {slide.elements.map((el) => {
        const selected = el.id === selectedId;
        return (
          <div
            key={el.id}
            className={selected ? `${styles.hit} ${styles.hitSelected}` : styles.hit}
            style={boxStyle(el)}
            data-element-id={el.id}
            data-selected={selected ? "true" : undefined}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect(el.id);
              if (e.pointerType === "mouse" && e.button !== 0) return;
              begin(e, el, "move");
            }}
          >
            {selected ? (
              <>
                {HANDLES.map((h) => (
                  <span
                    key={h}
                    className={styles.handle}
                    data-handle={h}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (e.pointerType === "mouse" && e.button !== 0) return;
                      begin(e, el, h);
                    }}
                  />
                ))}
                <span
                  className={styles.rotateHandle}
                  data-handle="rotate"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    begin(e, el, "rotate");
                  }}
                />
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
