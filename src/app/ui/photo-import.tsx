"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { DRAWING_CELLS, DRAWING_SIZE } from "../../lib/pixelqr/layout.ts";
import { PALETTE } from "../../lib/pixelqr/palette.ts";
import {
  BRIGHTNESS_RANGE,
  COLOR_RANGE,
  CONTRAST_RANGE,
  DEFAULT_LOOK,
  DEFAULT_VIEW,
  MAX_FILE_BYTES,
  MAX_SOURCE_PIXELS,
  ZOOM_MAX,
  ZOOM_MIN,
  adjustCells,
  averageCells,
  cropRect,
  prepareLab,
  quantize,
  voteCells,
  workingSize,
  type LabImage,
  type PhotoLook,
  type PhotoView,
} from "../../lib/pixelqr/photo.ts";
import type { Rgba } from "../../lib/pixelqr/raster.ts";
import styles from "./photo-import.module.css";

// Turns a picture from the visitor's own device into a first drawing for the board. Everything happens in this browser tab:
// the file is read here, never sent anywhere, and only the finished 64 x 64 drawing leaves this panel (through onUse).

const PREVIEW_PX = 256;
const MB = 1024 * 1024;

type Loaded = { rgba: Rgba; lab: LabImage; canvas: HTMLCanvasElement; name: string };

async function readPicture(file: File): Promise<Loaded> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`That file is too big. Use a picture under ${Math.round(MAX_FILE_BYTES / MB)} MB.`);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This browser cannot open that file as a picture. Try a JPG, PNG or WebP picture.");
  }
  try {
    if (bitmap.width < 1 || bitmap.height < 1) throw new Error("That picture is empty.");
    if (bitmap.width * bitmap.height > MAX_SOURCE_PIXELS) throw new Error("That picture is too large. Use one with fewer pixels.");
    const size = workingSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("This browser cannot work with pictures here.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const data = ctx.getImageData(0, 0, size.width, size.height);
    const rgba = { width: size.width, height: size.height, data: data.data };
    return { rgba, lab: prepareLab(rgba), canvas, name: file.name };
  } finally {
    bitmap.close();
  }
}

function round(v: number, places: number): number {
  const f = 10 ** places;
  return Math.round(v * f) / f;
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  show,
  disabled = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  show: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className={styles.slider}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
      <output htmlFor={id}>{show}</output>
    </div>
  );
}

/** A button that opens a panel for turning a picture into the first drawing. `onUse` gets 4096 cells (0..7) to put on the board. */
export function PhotoImport({ onUse }: { onUse: (cells: Uint8Array) => void }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<PhotoView>(DEFAULT_VIEW);
  const [look, setLook] = useState<PhotoLook>(DEFAULT_LOOK);
  const fileRef = useRef<HTMLInputElement>(null);
  const sourceRef = useRef<HTMLCanvasElement>(null);
  const resultRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(0);
  const drag = useRef<{ pointer: number; startX: number; startY: number; left: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  // Smooth: every picture pixel votes for its closest color. Dotted: the cell averages are mixed from dots of the colors.
  // The averages only depend on the picture and the view, so moving the look sliders in Dotted reuses them.
  const averaged = useMemo(() => (loaded && look.mode === "dotted" ? averageCells(loaded.rgba, view) : null), [loaded, view, look.mode]);
  const drawing = useMemo(() => {
    if (!loaded) return null;
    if (look.mode === "dotted") return averaged ? quantize(adjustCells(averaged, look), "dotted") : null;
    return voteCells(loaded.lab, view, look);
  }, [loaded, averaged, view, look]);

  const crop = loaded ? cropRect(loaded.rgba.width, loaded.rgba.height, view) : null;
  const freeX = loaded && crop ? loaded.rgba.width - crop.side > 0.5 : false;
  const freeY = loaded && crop ? loaded.rgba.height - crop.side > 0.5 : false;

  useEffect(() => {
    const canvas = sourceRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !loaded || !crop) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(loaded.canvas, crop.left, crop.top, crop.side, crop.side, 0, 0, canvas.width, canvas.height);
  });

  useEffect(() => {
    const ctx = resultRef.current?.getContext("2d");
    if (!ctx || !drawing) return;
    const pixels = new Uint8ClampedArray(DRAWING_CELLS * 4);
    for (let i = 0; i < DRAWING_CELLS; i++) {
      const c = PALETTE[drawing[i]];
      pixels[i * 4] = c[0];
      pixels[i * 4 + 1] = c[1];
      pixels[i * 4 + 2] = c[2];
      pixels[i * 4 + 3] = 255;
    }
    ctx.putImageData(new ImageData(pixels, DRAWING_SIZE, DRAWING_SIZE), 0, 0);
  }, [drawing]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    const mine = ++latest.current;
    setBusy(true);
    setError(null);
    try {
      const next = await readPicture(file);
      if (mine !== latest.current) return;
      setLoaded(next);
      setView(DEFAULT_VIEW);
      setLook(DEFAULT_LOOK);
    } catch (e) {
      if (mine !== latest.current) return;
      setError(e instanceof Error ? e.message : "That picture could not be read.");
    } finally {
      if (mine === latest.current) setBusy(false);
      if (fileRef.current) fileRef.current.value = ""; // so choosing the same file again works
    }
  }

  function close() {
    latest.current++; // a picture still being read is dropped
    setOpen(false);
    setLoaded(null);
    setBusy(false);
    setError(null);
    setView(DEFAULT_VIEW);
    setLook(DEFAULT_LOOK);
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!loaded || !crop) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, startX: e.clientX, startY: e.clientY, left: crop.left, top: crop.top };
    setDragging(true);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId || !loaded || !crop) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    // Dragging moves the picture under the finger, so the window moves the other way.
    const perPixel = crop.side / rect.width;
    const left = d.left - (e.clientX - d.startX) * perPixel;
    const top = d.top - (e.clientY - d.startY) * perPixel;
    const rangeX = loaded.rgba.width - crop.side;
    const rangeY = loaded.rgba.height - crop.side;
    setView((v) => ({
      zoom: v.zoom,
      x: rangeX > 0.5 ? Math.min(1, Math.max(0, left / rangeX)) : v.x,
      y: rangeY > 0.5 ? Math.min(1, Math.max(0, top / rangeY)) : v.y,
    }));
  }

  function endDrag() {
    drag.current = null;
    setDragging(false);
  }

  if (!open) {
    return (
      <div style={{ margin: "8px 0" }}>
        <button type="button" className="fq-btn fq-btn-small" onClick={() => setOpen(true)} data-testid="photo-open">
          Start from a picture
        </button>
      </div>
    );
  }

  return (
    <section className={styles.panel} aria-label="Make a drawing from a picture" data-testid="photo-panel">
      <p style={{ marginTop: 0 }}>
        Choose a picture from your device. It is turned into the 64 x 64 squares of the 8 colors right here in your browser; the
        picture itself is never uploaded. You can then keep changing the drawing with the brush.
      </p>
      <div className={styles.row}>
        <input ref={fileRef} type="file" accept="image/*" hidden data-testid="photo-file" onChange={(e) => void onFile(e.target.files?.[0])} />
        <button type="button" className="fq-btn fq-btn-small" disabled={busy} onClick={() => fileRef.current?.click()}>
          {loaded ? "Choose another picture" : "Choose a picture"}
        </button>
        {busy ? <span role="status">Reading the picture...</span> : null}
      </div>
      {error ? (
        <p role="alert" className="fq-error" data-testid="photo-error">
          {error}
        </p>
      ) : null}

      {loaded ? (
        <>
          <div className={styles.views}>
            <figure className={styles.view}>
              <canvas ref={sourceRef} width={PREVIEW_PX} height={PREVIEW_PX} className={styles.canvas} aria-label="The part of your picture that is used" />
              <figcaption>Your picture, the part that is used</figcaption>
            </figure>
            <figure className={styles.view}>
              <canvas
                ref={resultRef}
                width={DRAWING_SIZE}
                height={DRAWING_SIZE}
                className={`${styles.canvas} ${styles.result}`}
                data-dragging={dragging}
                data-testid="photo-result"
                aria-label="The drawing made from your picture. Drag to move the picture."
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              />
              <figcaption>The drawing. Drag it to move the picture.</figcaption>
            </figure>
          </div>

          <fieldset className={styles.looks}>
            <legend>Look</legend>
            <label className={styles.look}>
              <input type="radio" name="photo-look" checked={look.mode === "smooth"} onChange={() => setLook((l) => ({ ...l, mode: "smooth" }))} />
              <span>
                <strong>Smooth</strong>
                <br />
                <span className={styles.hint}>Each square takes the color that most of its part of the picture is closest to. Sharp edges. Best for logos and drawings.</span>
              </span>
            </label>
            <label className={styles.look}>
              <input type="radio" name="photo-look" checked={look.mode === "dotted"} onChange={() => setLook((l) => ({ ...l, mode: "dotted" }))} />
              <span>
                <strong>Dotted</strong>
                <br />
                <span className={styles.hint}>Mixes dots of the 8 colors, so greys and skin show up. Best for photos.</span>
              </span>
            </label>
          </fieldset>

          <div className={styles.sliders}>
            <Slider label="Zoom" min={ZOOM_MIN} max={ZOOM_MAX} step={0.05} value={view.zoom} show={`${round(view.zoom, 2)}x`} onChange={(zoom) => setView((v) => ({ ...v, zoom }))} />
            <Slider label="Left - right" min={0} max={1} step={0.01} value={view.x} show={`${Math.round(view.x * 100)}%`} disabled={!freeX} onChange={(x) => setView((v) => ({ ...v, x }))} />
            <Slider label="Up - down" min={0} max={1} step={0.01} value={view.y} show={`${Math.round(view.y * 100)}%`} disabled={!freeY} onChange={(y) => setView((v) => ({ ...v, y }))} />
            <Slider label="Brightness" min={BRIGHTNESS_RANGE[0]} max={BRIGHTNESS_RANGE[1]} step={1} value={look.brightness} show={`${look.brightness > 0 ? "+" : ""}${look.brightness}`} onChange={(brightness) => setLook((l) => ({ ...l, brightness }))} />
            <Slider label="Contrast" min={CONTRAST_RANGE[0]} max={CONTRAST_RANGE[1]} step={0.05} value={look.contrast} show={`${round(look.contrast, 2)}x`} onChange={(contrast) => setLook((l) => ({ ...l, contrast }))} />
            <Slider label="Color strength" min={COLOR_RANGE[0]} max={COLOR_RANGE[1]} step={0.05} value={look.color} show={`${round(look.color, 2)}x`} onChange={(color) => setLook((l) => ({ ...l, color }))} />
          </div>
          <p className={styles.hint}>Only 8 colors are available, so some colors in a photo will change. Try Dotted, or raise the color strength.</p>
        </>
      ) : null}

      <div className={styles.row} style={{ marginTop: 8 }}>
        <button
          type="button"
          className="fq-btn fq-btn-small"
          onClick={() => {
            setView(DEFAULT_VIEW);
            setLook(DEFAULT_LOOK);
          }}
          disabled={!loaded}
        >
          Reset
        </button>
        <button
          type="button"
          className="fq-btn fq-btn-small fq-btn-primary"
          disabled={!drawing}
          data-testid="photo-use"
          onClick={() => {
            if (!drawing) return;
            onUse(drawing.slice());
            close();
          }}
        >
          Use this picture
        </button>
        <button type="button" className="fq-btn fq-btn-small" onClick={close}>
          Cancel
        </button>
      </div>
    </section>
  );
}
