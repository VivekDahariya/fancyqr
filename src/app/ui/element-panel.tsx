"use client";

import { SHAPE_KINDS, type ShapeKind } from "../../lib/deck/config.ts";
import { type LayerMove, canAddText, clampText, elementLabel, textBudget, textLength } from "../../lib/deck/elements.ts";
import type { TransformMove } from "../../lib/deck/geometry.ts";
import { canStartDrawing, drawColor } from "../../lib/deck/drawing.ts";
import { SHAPE_LABELS, canAddElement, type ShapeStyle } from "../../lib/deck/objects.ts";
import { canAddPicture, canAddVideo } from "../../lib/deck/media-elements.ts";
import { PICTURE_ACCEPT } from "../../lib/media/client-upload.ts";
import { VIDEO_ACCEPT } from "../../lib/media/client-video.ts";
import type { TextStyle } from "../../lib/deck/style.ts";
import type { Deck, DeckElement } from "../../lib/deck/types.ts";
import { useRef } from "react";
import styles from "./deck-editor.module.css";
import { ColorPicker } from "./color-picker.tsx";
import { EmojiPanel } from "./emoji-panel.tsx";
import { ShapeStylePanel } from "./shape-style-panel.tsx";
import { TextStylePanel } from "./text-style-panel.tsx";

const TRANSFORMS: { move: TransformMove; label: string }[] = [
  { move: "left", label: "Move left" },
  { move: "right", label: "Move right" },
  { move: "up", label: "Move up" },
  { move: "down", label: "Move down" },
  { move: "rotate-left", label: "Rotate left" },
  { move: "rotate-right", label: "Rotate right" },
  { move: "smaller", label: "Smaller" },
  { move: "larger", label: "Larger" },
];

const MOVES: { move: LayerMove; label: string }[] = [
  { move: "front", label: "To front" },
  { move: "forward", label: "Forward" },
  { move: "backward", label: "Backward" },
  { move: "back", label: "To back" },
];

/** The things that go onto the slide: text, emoji, a drawing, a picture, a video. A vertical rail beside the slide. */
export function AddTools({
  deck,
  slideIndex,
  onAddText,
  onAddEmoji,
  onStartDraw,
  onPickPicture,
  onPickVideo,
  uploading,
  progress,
  uploadError,
}: {
  deck: Deck;
  slideIndex: number;
  onAddText: () => void;
  onAddEmoji: () => void;
  onStartDraw: () => void;
  onPickPicture: (file: File) => void;
  onPickVideo: (file: File) => void;
  /** What is being uploaded right now (one file at a time), or null. */
  uploading: "picture" | "video" | null;
  /** Whole percent of the file sent so far, or null when not known. */
  progress: number | null;
  uploadError: string | null;
}) {
  const addBlocked = canAddText(deck, slideIndex);
  const slideFull = canAddElement(deck, slideIndex) !== null;
  const drawBlocked = canStartDrawing(deck, slideIndex);
  const pictureBlocked = canAddPicture(deck, slideIndex);
  const videoBlocked = canAddVideo(deck, slideIndex);
  const fileInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  return (
    <section className={styles.panel} aria-labelledby="add-heading">
      <h2 id="add-heading">Add</h2>
      <div className={styles.toolGroup}>
        <button type="button" onClick={onAddText} disabled={addBlocked !== null}>
          Add text
        </button>
        <button type="button" onClick={onAddEmoji} disabled={slideFull}>
          Add emoji
        </button>
        <button type="button" onClick={onStartDraw} disabled={drawBlocked !== null}>
          Draw
        </button>
        <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading !== null || pictureBlocked !== null}>
          {uploading === "picture" ? "Uploading..." : "Add picture"}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept={PICTURE_ACCEPT}
          hidden
          aria-label="Choose a picture"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so choosing the same file again still counts
            if (file) onPickPicture(file);
          }}
        />
        <button type="button" onClick={() => videoInput.current?.click()} disabled={uploading !== null || videoBlocked !== null}>
          {uploading === "video" ? "Uploading..." : "Add video"}
        </button>
        <input
          ref={videoInput}
          type="file"
          accept={VIDEO_ACCEPT}
          hidden
          aria-label="Choose a video"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so choosing the same file again still counts
            if (file) onPickVideo(file);
          }}
        />
      </div>
      {addBlocked ? <span className={styles.hint}>{addBlocked}</span> : null}
      {drawBlocked && !slideFull ? <span className={styles.hint}>{drawBlocked}</span> : null}
      {pictureBlocked && !slideFull ? <span className={styles.hint}>{pictureBlocked}</span> : null}
      {videoBlocked && !slideFull ? <span className={styles.hint}>{videoBlocked}</span> : null}
      {uploading !== null ? (
        <span role="status" className={styles.hint}>
          {uploading === "video" ? "Uploading your video. A large video can take a while..." : "Uploading your picture..."}
          {progress !== null ? (
            <>
              {" "}
              <progress max={100} value={progress} aria-label="Upload progress" data-testid="upload-progress" /> {progress}%
            </>
          ) : null}
        </span>
      ) : null}
      {uploadError ? <p role="alert" className={styles.problem} data-testid="upload-error">{uploadError}</p> : null}
      <details className={styles.rules}>
        <summary>Picture and video rules</summary>
        <span className={styles.hint}>Pictures: JPEG, PNG or WebP, up to 5 MB each. Camera and location details are removed.</span>
        <span className={styles.hint}>Videos: MP4, MOV or WebM, up to 50 MB each, at most 2. Use H.264 (not HEVC / H.265). Location and camera details are removed.</span>
      </details>
    </section>
  );
}

/** The shapes, one button each, in a vertical rail on the other side of the slide. */
export function ShapeTools({ deck, slideIndex, onAddShape }: { deck: Deck; slideIndex: number; onAddShape: (kind: ShapeKind) => void }) {
  const slideFull = canAddElement(deck, slideIndex) !== null;
  return (
    <section className={styles.panel} aria-labelledby="shapes-heading">
      <h2 id="shapes-heading">Shapes</h2>
      <div className={styles.toolGroup} role="group" aria-label="Add a shape">
        {SHAPE_KINDS.map((k) => (
          <button key={k} type="button" disabled={slideFull} onClick={() => onAddShape(k)}>
            {SHAPE_LABELS[k]}
          </button>
        ))}
      </div>
    </section>
  );
}

/** What is on the slide, back to front, so anything can be picked even when it is hidden behind something else. */
export function ElementList({ deck, slideIndex, selected, onSelect }: { deck: Deck; slideIndex: number; selected: DeckElement | null; onSelect: (id: string | null) => void }) {
  const elements = deck.slides[slideIndex].elements;
  return (
    <section className={`${styles.panel} ${styles.listPanel}`} aria-labelledby="elements-heading">
      <h2 id="elements-heading">On this slide</h2>
      {elements.length === 0 ? (
        <p className={styles.hint}>Nothing on this slide yet.</p>
      ) : (
        <>
          <span id="elements-order" className={styles.hint}>
            Back to front: the last one is on top.
          </span>
          <ol className={styles.elementList} aria-describedby="elements-order">
            {elements.map((el) => (
              <li key={el.id}>
                <button type="button" aria-current={selected?.id === el.id ? "true" : undefined} onClick={() => onSelect(el.id)}>
                  {elementLabel(el)}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

/** The controls for the one element that is selected: its words, look, layer, place and size. Scrolls on its own when it is tall. */
export function Inspector({
  deck,
  slideIndex,
  selected,
  onSelect,
  onText,
  onLayer,
  onTransform,
  onStyle,
  onDrawColor,
  onShapeStyle,
  onEmoji,
  onDelete,
}: {
  deck: Deck;
  slideIndex: number;
  selected: DeckElement | null;
  onSelect: (id: string | null) => void;
  onText: (value: string) => void;
  onLayer: (move: LayerMove) => void;
  onTransform: (move: TransformMove) => void;
  onStyle: (patch: Partial<TextStyle>) => void;
  onDrawColor: (hex: string) => void;
  onShapeStyle: (patch: Partial<ShapeStyle>) => void;
  onEmoji: (emoji: string) => void;
  onDelete: () => void;
}) {
  const elements = deck.slides[slideIndex].elements;
  const position = selected ? elements.findIndex((e) => e.id === selected.id) : -1;
  const budget = selected && selected.type === "text" ? textBudget(deck, selected.id) : 0;

  return (
    <section className={`${styles.panel} ${styles.inspectorPanel}`} aria-labelledby="inspector-heading">
      <h2 id="inspector-heading">Selected</h2>
      {selected ? (
        <div className={styles.inspector} role="group" aria-label={`Selected: ${elementLabel(selected)}`}>
          {selected.type === "text" ? (
            <div className={styles.field}>
              <label htmlFor="element-text">Text</label>
              <textarea id="element-text" rows={3} value={selected.text} onChange={(e) => onText(clampText(e.target.value, budget))} />
              <span className={styles.hint} data-testid="text-counter">
                {textLength(selected.text)} / {budget}
              </span>
            </div>
          ) : null}
          {selected.type === "text" ? <TextStylePanel el={selected} onStyle={onStyle} /> : null}
          {selected.type === "shape" ? <ShapeStylePanel el={selected} onStyle={onShapeStyle} /> : null}
          {selected.type === "emoji" ? <EmojiPanel key={selected.id} el={selected} onEmoji={onEmoji} /> : null}
          {selected.type === "draw" ? (
            <>
              <ColorPicker label="Drawing color" value={drawColor(selected) ?? ""} onChange={onDrawColor} />
              {drawColor(selected) === null ? <span className={styles.hint}>This drawing uses more than one color. Choosing a color recolors all of it.</span> : null}
            </>
          ) : null}
          <div className={styles.segment} role="group" aria-label="Layer">
            {MOVES.map(({ move, label }) => {
              const atEnd = move === "front" || move === "forward" ? position === elements.length - 1 : position === 0;
              return (
                <button key={move} type="button" disabled={atEnd} onClick={() => onLayer(move)}>
                  {label}
                </button>
              );
            })}
          </div>
          <div className={styles.segment} role="group" aria-label="Position and size">
            {TRANSFORMS.map(({ move, label }) => (
              <button key={move} type="button" onClick={() => onTransform(move)}>
                {label}
              </button>
            ))}
          </div>
          <span className={styles.hint}>You can also drag the element on the slide, drag its square handles to resize and its round handle to turn it.</span>
          <div className={styles.row}>
            <button type="button" onClick={onDelete}>
              Delete element
            </button>
            <button type="button" onClick={() => onSelect(null)}>
              Deselect
            </button>
          </div>
        </div>
      ) : (
        <p className={styles.hint}>Click an element on the slide, or pick one from the list.</p>
      )}
    </section>
  );
}
