"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { checkDrawingAction, replaceQrAction, saveDrawingAction, type SaveDrawingState } from "../actions/qr.ts";
import { drawingToString } from "../../lib/pixelqr/codec.ts";
import { DRAWING_CELLS, DRAWING_SIZE } from "../../lib/pixelqr/layout.ts";
import { PALETTE } from "../../lib/pixelqr/palette.ts";
import { PhotoImport } from "./photo-import.tsx";
import styles from "./drawing-board.module.css";

// Same order as PALETTE: the digit a cell stores is its index here.
const COLOR_NAMES = ["White", "Black", "Red", "Green", "Blue", "Orange", "Yellow", "Violet"];
const BRUSH_SIZES = [1, 2, 3] as const;
const HISTORY_LIMIT = 50;
const WHITE_CELL = 0;

type Tool = "draw" | "fill";
type Check =
  | { for: string; status: "checking" }
  | { for: string; status: "free" }
  | { for: string; status: "taken" }
  | { for: string; status: "error"; message: string };

function paintBrush(cells: Uint8Array, cx: number, cy: number, size: number, color: number): void {
  const half = Math.floor((size - 1) / 2);
  for (let y = cy - half; y < cy - half + size; y++) {
    for (let x = cx - half; x < cx - half + size; x++) {
      if (x >= 0 && x < DRAWING_SIZE && y >= 0 && y < DRAWING_SIZE) cells[y * DRAWING_SIZE + x] = color;
    }
  }
}

// Paints a straight run of cells from (x0,y0) to (x1,y1) so a fast drag leaves no gaps.
function paintLine(
  prev: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  color: number,
): Uint8Array {
  const next = prev.slice();
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  for (;;) {
    paintBrush(next, x, y, size, color);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
  return next;
}

function floodFill(prev: Uint8Array, startX: number, startY: number, color: number): Uint8Array {
  const target = prev[startY * DRAWING_SIZE + startX];
  if (target === color) return prev;
  const next = prev.slice();
  const stack: number[] = [startY * DRAWING_SIZE + startX];
  while (stack.length > 0) {
    const i = stack.pop() as number;
    if (next[i] !== target) continue;
    next[i] = color;
    const x = i % DRAWING_SIZE;
    const y = (i - x) / DRAWING_SIZE;
    if (x > 0) stack.push(i - 1);
    if (x < DRAWING_SIZE - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - DRAWING_SIZE);
    if (y < DRAWING_SIZE - 1) stack.push(i + DRAWING_SIZE);
  }
  return next;
}

/** "first": the surprise has no QR yet. "replace": it has one, and a new one takes its place (the old image stops working). */
export function DrawingBoard({ surpriseId, mode = "first" }: { surpriseId: string; mode?: "first" | "replace" }) {
  const [cells, setCells] = useState<Uint8Array>(() => new Uint8Array(DRAWING_CELLS));
  const [history, setHistory] = useState<Uint8Array[]>([]);
  const [color, setColor] = useState(1); // black
  const [tool, setTool] = useState<Tool>("draw");
  const [brush, setBrush] = useState<number>(1);
  const [check, setCheck] = useState<Check | null>(null);
  // The drawing text of the last save attempt, so its error disappears once the drawing changes.
  const [submittedText, setSubmittedText] = useState<string | null>(null);
  // Replacing asks "are you sure?" first; changing the drawing afterwards cancels that question.
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null);
  const [saveState, saveAction, saving] = useActionState<SaveDrawingState, FormData>(
    mode === "replace" ? replaceQrAction : saveDrawingAction,
    undefined,
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pressedRef = useRef(false);
  const lastCellRef = useRef<{ x: number; y: number } | null>(null);

  const drawing = drawingToString(cells);
  const text = drawing.ok ? drawing.value : "";
  const shownCheck = check && check.for === text ? check : null;
  const saveError = saveState?.error && submittedText === text ? saveState.error : null;
  const confirming = mode === "replace" && confirmedFor === text;
  const replaced = saveState?.done === true;
  // A saved or replaced QR is shown by loading its page from scratch: the page is already open, so a soft redirect to the
  // same address would leave the old screen (the board, or the old QR) in place.
  useEffect(() => {
    if (replaced) window.location.assign(new URL(`/dashboard/${encodeURIComponent(surpriseId)}/qr`, window.location.origin).href);
  }, [replaced, surpriseId]);

  // Paint the cells onto the 64 x 64 canvas, which CSS scales up without smoothing.
  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const pixels = new Uint8ClampedArray(DRAWING_CELLS * 4);
    for (let i = 0; i < DRAWING_CELLS; i++) {
      const c = PALETTE[cells[i]];
      pixels[i * 4] = c[0];
      pixels[i * 4 + 1] = c[1];
      pixels[i * 4 + 2] = c[2];
      pixels[i * 4 + 3] = 255;
    }
    ctx.putImageData(new ImageData(pixels, DRAWING_SIZE, DRAWING_SIZE), 0, 0);
  }, [cells]);

  function cellAt(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * DRAWING_SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * DRAWING_SIZE);
    return {
      x: Math.min(DRAWING_SIZE - 1, Math.max(0, x)),
      y: Math.min(DRAWING_SIZE - 1, Math.max(0, y)),
    };
  }

  function pushHistory() {
    setHistory((h) => [...h.slice(-(HISTORY_LIMIT - 1)), cells]);
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const { x, y } = cellAt(e);
    pushHistory();
    if (tool === "fill") {
      setCells((prev) => floodFill(prev, x, y, color));
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    pressedRef.current = true;
    lastCellRef.current = { x, y };
    setCells((prev) => paintLine(prev, x, y, x, y, brush, color));
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!pressedRef.current || !lastCellRef.current) return;
    const { x, y } = cellAt(e);
    const last = lastCellRef.current;
    if (x === last.x && y === last.y) return;
    lastCellRef.current = { x, y };
    setCells((prev) => paintLine(prev, last.x, last.y, x, y, brush, color));
  }

  function endStroke() {
    pressedRef.current = false;
    lastCellRef.current = null;
  }

  function undo() {
    if (history.length === 0) return;
    setCells(history[history.length - 1]);
    setHistory(history.slice(0, -1));
  }

  // A picture turned into a drawing replaces the board, and Undo brings the old board back.
  function usePicture(next: Uint8Array) {
    pushHistory();
    setCells(next);
  }

  function clearAll() {
    pushHistory();
    setCells(new Uint8Array(DRAWING_CELLS).fill(WHITE_CELL));
  }

  async function checkAvailability() {
    const asked = text;
    setCheck({ for: asked, status: "checking" });
    try {
      const r = await checkDrawingAction(asked);
      setCheck(r.status === "error" ? { for: asked, status: "error", message: r.message } : { for: asked, status: r.status });
    } catch {
      setCheck({ for: asked, status: "error", message: "Could not check right now. Try again." });
    }
  }

  return (
    <div className={styles.board}>
      <div className={styles.layout}>
      <div className={styles.controls}>
      <p>
        Draw the picture that will be your QR, or start from a photo of your own. The canvas is 64 x 64 squares in 8 colors,
        and every drawing can only belong to one surprise: if someone has already used yours, change it a little.
      </p>

      <PhotoImport onUse={usePicture} />

      <div role="group" aria-label="Colors" style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}>
        {PALETTE.map((rgb, i) => (
          <button
            key={COLOR_NAMES[i]}
            type="button"
            onClick={() => setColor(i)}
            aria-label={COLOR_NAMES[i]}
            aria-pressed={color === i}
            title={COLOR_NAMES[i]}
            style={{
              width: 36,
              height: 36,
              background: `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`,
              border: "2px solid var(--edge)",
              borderRadius: 6,
              outline: color === i ? "3px solid var(--accent)" : "none",
              outlineOffset: 2,
              boxShadow: color === i ? "none" : "2px 2px 0 var(--shadow-ink)",
              transform: color === i ? "translate(2px, 2px)" : "none",
              cursor: "pointer",
            }}
          />
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "8px 0" }}>
        <button type="button" aria-pressed={tool === "draw"} onClick={() => setTool("draw")} className="fq-btn fq-btn-small">
          Draw
        </button>
        <button type="button" aria-pressed={tool === "fill"} onClick={() => setTool("fill")} className="fq-btn fq-btn-small">
          Fill
        </button>
        {BRUSH_SIZES.map((b) => (
          <button key={b} type="button" aria-pressed={brush === b} onClick={() => setBrush(b)} disabled={tool === "fill"} className="fq-btn fq-btn-small">
            Brush {b}
          </button>
        ))}
        <button type="button" onClick={undo} disabled={history.length === 0} className="fq-btn fq-btn-small">
          Undo
        </button>
        <button type="button" onClick={clearAll} className="fq-btn fq-btn-small">
          Clear
        </button>
      </div>
      </div>

      <div className={styles.canvasBox}>
        <canvas
          ref={canvasRef}
          width={DRAWING_SIZE}
          height={DRAWING_SIZE}
          aria-label="Drawing board, 64 by 64 squares"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          style={{ width: "100%", height: "100%", imageRendering: "pixelated", touchAction: "none", cursor: "crosshair", display: "block" }}
        />
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            backgroundImage:
              "linear-gradient(to right, rgba(128,128,128,0.25) 1px, transparent 1px), linear-gradient(to bottom, rgba(128,128,128,0.25) 1px, transparent 1px)",
            backgroundSize: `calc(100% / ${DRAWING_SIZE}) calc(100% / ${DRAWING_SIZE})`,
          }}
        />
      </div>

      <div className={styles.finish}>
      <div style={{ margin: "12px 0" }}>
        <button type="button" onClick={checkAvailability} disabled={shownCheck?.status === "checking"} className="fq-btn fq-btn-small">
          {shownCheck?.status === "checking" ? "Checking..." : "Check if this drawing is available"}
        </button>
        {shownCheck?.status === "free" ? <p role="status">This drawing is available.</p> : null}
        {shownCheck?.status === "taken" ? <p role="status">That drawing is already used. Try changing it a little bit.</p> : null}
        {shownCheck?.status === "error" ? (
          <p role="alert" className="fq-error">
            {shownCheck.message}
          </p>
        ) : null}
      </div>

      <form
        action={(formData) => {
          setSubmittedText(text);
          saveAction(formData);
        }}
      >
        <input type="hidden" name="id" value={surpriseId} />
        <input type="hidden" name="drawing" value={text} />
        {mode === "replace" ? (
          <>
            <p>Saving makes this drawing the NEW QR for this surprise.</p>
            {saveError ? (
              <p role="alert" className="fq-error">
                {saveError}
              </p>
            ) : null}
            {confirming ? (
              <div role="group" aria-label="Confirm replacing the QR" className="fq-confirm">
                <p>
                  Replace the QR? The old QR image stops working at once, and the views and devices used so far start
                  again.
                </p>
                <button type="submit" disabled={saving || replaced} className="fq-btn fq-btn-danger">
                  {saving || replaced ? "Replacing..." : "Yes, replace my QR"}
                </button>{" "}
                <button type="button" disabled={saving || replaced} onClick={() => setConfirmedFor(null)} className="fq-btn">
                  Keep my old QR
                </button>
              </div>
            ) : (
              <button type="button" disabled={saving || text === ""} onClick={() => setConfirmedFor(text)} className="fq-btn fq-btn-primary">
                Use this drawing as my new QR
              </button>
            )}
          </>
        ) : (
          <>
            <p>Saving makes this drawing the QR for this surprise.</p>
            {saveError ? (
              <p role="alert" className="fq-error">
                {saveError}
              </p>
            ) : null}
            <button type="submit" disabled={saving || replaced || text === ""} className="fq-btn fq-btn-primary">
              {saving || replaced ? "Saving..." : "Save this drawing as my QR"}
            </button>
          </>
        )}
      </form>
      </div>
      </div>
    </div>
  );
}
