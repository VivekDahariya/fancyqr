"use client";

import { startTransition, useActionState, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { createDeckSurpriseAction, updateDeckSurpriseAction, type DeckFormState } from "../actions/deck-surprises.ts";
import { LIMITS, RATIOS, TRANSITIONS, type Ratio, type ShapeKind, type Transition } from "../../lib/deck/config.ts";
import { addElement, deckProblem, moveLayer, newTextElement, removeElement, setText, type LayerMove } from "../../lib/deck/elements.ts";
import { DEFAULT_PEN_COLOR, DEFAULT_PEN_PERCENT, buildDrawing, canAddStroke, canStartDrawing, clampPen, finishStroke, setDrawColor, type PenStroke } from "../../lib/deck/drawing.ts";
import { canAddPicture, canAddVideo, newPicture, newVideo, withPictureBackground } from "../../lib/deck/media-elements.ts";
import { PICTURE_ACCEPT, type UploadedPicture } from "../../lib/media/client-upload.ts";
import { uploadPictureDirect, uploadVideoDirect } from "../../lib/media/client-direct.ts";
import { uploadPictures } from "../../lib/media/client-batch.ts";
import { fetchStorageUsage } from "../../lib/media/client-usage.ts";
import { prepareVideo } from "../../lib/media/client-video.ts";
import type { StorageUsage } from "../../lib/media/storage-usage.ts";
import { newEmoji, newShape, setEmoji, setShapeStyle, type ShapeStyle } from "../../lib/deck/objects.ts";
import { setBackground, setBackgroundAll, setTextStyle, type TextStyle } from "../../lib/deck/style.ts";
import { setBox, transformBox, type Box, type TransformMove } from "../../lib/deck/geometry.ts";
import { elementToRatio } from "../../lib/deck/ratio.ts";
import { aspectOf } from "../../lib/deck/stage.ts";
import { TEMPLATES, buildTemplate, buildTemplatePreview, type Template, type TemplateId } from "../../lib/deck/templates.ts";
import type { Background, Deck, DeckElement } from "../../lib/deck/types.ts";
import { addSlideEverywhere, editEverywhere, removeSlideEverywhere, switchRatio, type Variants } from "../../lib/deck/variants.ts";
import styles from "./deck-editor.module.css";
import { BackgroundPanel } from "./background-panel.tsx";
import { DrawLayer } from "./draw-layer.tsx";
import { DrawPanel } from "./draw-panel.tsx";
import { AddTools, ElementList, Inspector, ShapeTools } from "./element-panel.tsx";
import { DashboardBack, PageHead, headTitle } from "./page-head.tsx";
import { SlideSettings } from "./slide-settings.tsx";
import { SlideCanvas } from "./slide-view.tsx";
import { StageOverlay } from "./stage-overlay.tsx";
import { StorageMeter } from "./storage-meter.tsx";

export type DeckEditorLimits = { titleMax: number; maxScans: number; maxViewers: number };

/** A surprise that is being edited: the editor opens on its slides and saves over it, keeping its QR. */
export type ExistingSurprise = {
  id: string;
  title: string;
  maxScans: number;
  maxScansPerDevice: number;
  maxViewers: number;
  allowDownload: boolean;
  scansUsed: number;
  viewersUsed: number;
  deck: Deck;
};

/** Where the editor loads its own uploaded pictures from: the maker is logged in, so the file is theirs to see. */
const editorMediaSrc = (mediaId: string) => `/api/media/${mediaId}`;

const RATIO_LABELS: Record<Ratio, string> = { "1:1": "Square", "9:16": "Portrait", "16:9": "Wide" };
const TRANSITION_LABELS: Record<Transition, string> = { none: "None", fade: "Fade", slide: "Slide", zoom: "Zoom" };

type Pending = "remove" | "reset" | null;

/** Puts a new element on top of a slide in the current shape and, mapped to it, in every remembered shape. */
function placeElement(deck: Deck, variants: Variants, slideIndex: number, el: DeckElement): { deck: Deck; variants: Variants } | null {
  const from = deck.ratio;
  return editEverywhere(deck, variants, (d) => addElement(d, slideIndex, d.ratio === from ? el : elementToRatio(el, from, d.ratio)));
}

export function DeckEditor({ limits, storage, existing }: { limits: DeckEditorLimits; storage: StorageUsage; existing?: ExistingSurprise }) {
  const [state, formAction, submitting] = useActionState<DeckFormState, FormData>(existing ? updateDeckSurpriseAction : createDeckSurpriseAction, undefined);

  const [deck, setDeck] = useState<Deck | null>(existing?.deck ?? null);
  const [current, setCurrent] = useState(0);
  // The deck as it was in each slide shape already visited, so switching back is exact (see variants.ts).
  const [variants, setVariants] = useState<Variants>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  // The studio is the first step; who can open it is the second, on the same page, with nothing lost going back and forth.
  const [step, setStep] = useState<"design" | "privacy">("design");
  const titleInput = useRef<HTMLInputElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const privacyBox = useRef<HTMLFieldSetElement>(null);
  const cameBack = useRef(false);
  // While drawing: the strokes drawn so far (not yet part of the deck). The pen settings stay between drawings.
  const [drawing, setDrawing] = useState<PenStroke[] | null>(null);
  const [penColor, setPenColor] = useState(DEFAULT_PEN_COLOR);
  const [penPercent, setPenPercent] = useState(DEFAULT_PEN_PERCENT);
  // One file uploads at a time. Uploading takes a moment; everything else stays usable meanwhile.
  const [uploading, setUploading] = useState<"picture" | "video" | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // How much of the file being uploaded has been sent, in whole percent, or null when it is not known (yet).
  const [progress, setProgress] = useState<number | null>(null);
  const reportProgress = (fraction: number) => setProgress(Math.round(fraction * 100));
  // Problems with a picture chosen as a background are shown with the background controls, not up with the elements.
  const [backgroundPictureError, setBackgroundPictureError] = useState<string | null>(null);
  // How much of the account's space is used. It is read again after every upload, because an upload is what changes it.
  const [usage, setUsage] = useState<StorageUsage>(storage);
  async function refreshUsage() {
    const fresh = await fetchStorageUsage();
    if (fresh) setUsage(fresh);
  }
  // The upload finishes later, so it must add the picture to the editor as it is THEN, not as it was when the file was chosen.
  const latest = useRef<{ deck: Deck | null; variants: Variants; current: number }>({ deck: null, variants: {}, current: 0 });

  // Plain controlled fields: they keep what was typed when the server sends an error back.
  // When editing, the limits start as they are saved now: the maker is asked again, never silently kept.
  const [title, setTitle] = useState(existing?.title ?? "");
  const [maxScans, setMaxScans] = useState(String(existing?.maxScans ?? 10));
  const [maxScansPerDevice, setMaxScansPerDevice] = useState(String(existing?.maxScansPerDevice ?? 3));
  const [maxViewers, setMaxViewers] = useState(String(existing?.maxViewers ?? 3));
  const [allowDownload, setAllowDownload] = useState(existing?.allowDownload ?? false);

  // Why the deck cannot be saved yet (an empty text box, nothing on any slide, ...). Null when it can.
  const problem = useMemo(() => (deck ? deckProblem(deck) : null), [deck]);

  // One preview deck per template, built once so their ids stay put. Photo templates show stand-ins for the pictures.
  const [previews] = useState(() => {
    const out: Partial<Record<TemplateId, Deck>> = {};
    for (const t of TEMPLATES) {
      const d = buildTemplatePreview(t.id);
      if (d) out[t.id] = d;
    }
    return out;
  });

  // A photo template first asks for its pictures; the deck is built once they are uploaded.
  const [starting, setStarting] = useState<TemplateId | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const startInput = useRef<HTMLInputElement>(null);
  const startFor = useRef<Template | null>(null);

  // The form is submitted by hand on purpose. React resets a form once a form action finishes, which
  // would clear the checkbox (and anything else not re-rendered) when the server answers with an
  // error. Submitting through this handler never resets the form, so nothing typed is lost.
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Enter in the name box on the first step goes to the next step: nothing is saved until the second.
    if (step === "design") {
      goNext();
      return;
    }
    if (problem !== null || drawing !== null) return;
    const data = new FormData(e.currentTarget);
    startTransition(() => formAction(data));
  }

  function goNext() {
    if (problem !== null || drawing !== null || uploading !== null) return;
    if (titleInput.current && !titleInput.current.reportValidity()) return;
    setStep("privacy");
    window.scrollTo(0, 0);
  }

  function goBack() {
    cameBack.current = true;
    setStep("design");
  }

  function begin(d: Deck) {
    setDeck(d);
    setVariants({});
    setCurrent(0);
    setSelectedId(null);
    setPending(null);
  }

  function chooseTemplate(t: Template) {
    if (t.photos === 0) {
      const d = buildTemplate(t.id);
      if (d) begin(d);
      return;
    }
    const input = startInput.current;
    if (!input) return;
    startFor.current = t;
    input.multiple = t.photos > 1;
    input.click();
  }

  async function onStartFiles(files: File[]) {
    const t = startFor.current;
    startFor.current = null;
    if (!t || files.length === 0) return;
    setStartError(null);
    setStarting(t.id);
    const r = await uploadPictures(files, t.photos, (f) => uploadPictureDirect(f));
    setStarting(null);
    void refreshUsage();
    if (!r.ok) {
      setStartError(r.error);
      return;
    }
    const d = buildTemplate(t.id, r.value);
    if (!d) {
      setStartError("That layout could not be started. Please try again.");
      return;
    }
    begin(d);
  }

  useEffect(() => {
    latest.current = { deck, variants, current };
  });

  // Moving between the two steps puts the keyboard where the new step starts.
  useEffect(() => {
    if (step === "privacy") privacyBox.current?.focus();
    else if (cameBack.current) {
      cameBack.current = false;
      nextButton.current?.focus();
    }
  }, [step]);

  if (deck === null) {
    return (
      <div className={styles.editor}>
        <PageHead kind={existing ? "edit" : "new"} />
        <section aria-labelledby="template-heading">
          <h2 id="template-heading">Choose a starting point</h2>
          <p className={styles.hint}>Pick one to start from. You can change everything afterwards.</p>
          <ul className={styles.templates}>
            {TEMPLATES.map((t) => {
              const preview = previews[t.id];
              return (
                <li key={t.id} className={styles.card}>
                  <div className={styles.thumb} aria-hidden="true" style={{ "--ar": 1 } as CSSProperties}>
                    {preview ? <SlideCanvas deck={preview} slide={preview.slides[0]} /> : null}
                  </div>
                  <strong>{t.name}</strong>
                  <span className={styles.hint}>{t.description}</span>
                  <button
                    type="button"
                    disabled={starting !== null}
                    onClick={() => chooseTemplate(t)}
                    aria-label={t.photos === 0 ? `Use ${t.name}` : `Choose photos for ${t.name}`}
                  >
                    {starting === t.id ? "Uploading..." : t.photos === 0 ? "Use this" : t.photos === 1 ? "Choose photo" : `Choose ${t.photos} photos`}
                  </button>
                </li>
              );
            })}
          </ul>
          <input
            ref={startInput}
            type="file"
            accept={PICTURE_ACCEPT}
            hidden
            aria-label="Choose your photos"
            data-testid="start-files"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = ""; // so choosing the same files again still counts
              void onStartFiles(files);
            }}
          />
          {starting !== null ? <p role="status" className={styles.hint}>Uploading your photos...</p> : null}
          {startError ? <p role="alert" className={styles.problem} data-testid="start-error">{startError}</p> : null}
          <p className={styles.hint}>Photos: JPEG, PNG or WebP, up to 5 MB each. Camera and location details are removed.</p>
          <StorageMeter usage={usage} />
        </section>
      </div>
    );
  }

  const slide = deck.slides[current];
  const count = deck.slides.length;
  const selected = slide.elements.find((e) => e.id === selectedId) ?? null;

  function onRatio(r: Ratio) {
    if (!deck) return;
    const next = switchRatio(deck, variants, r);
    setDeck(next.deck);
    setVariants(next.variants);
  }

  function onTransition(t: Transition) {
    if (!deck) return;
    const next = editEverywhere(deck, variants, (d) => ({ ...d, transition: t }));
    if (!next) return;
    setDeck(next.deck);
    setVariants(next.variants);
  }

  function onAdd() {
    if (!deck) return;
    const r = addSlideEverywhere(deck, variants);
    if (!r) return;
    setDeck(r.deck);
    setVariants(r.variants);
    setCurrent(r.index);
    setSelectedId(null);
    setPending(null);
  }

  function onRemove() {
    if (!deck) return;
    const r = removeSlideEverywhere(deck, variants, current);
    setPending(null);
    if (!r) return;
    setDeck(r.deck);
    setVariants(r.variants);
    setCurrent(r.index);
    setSelectedId(null);
  }

  // Edits that mean the same in every slide shape are applied to the deck and to every remembered
  // shape, so switching shape back and forth keeps them (see variants.ts).
  function apply(edit: (d: Deck) => Deck | null): boolean {
    if (!deck) return false;
    const r = editEverywhere(deck, variants, edit);
    if (!r) return false;
    setDeck(r.deck);
    setVariants(r.variants);
    return true;
  }

  // Adds a new element on top of the current slide in the current shape, and in every remembered shape (mapped to it).
  function addNew(el: DeckElement) {
    if (!deck) return;
    const r = placeElement(deck, variants, current, el);
    if (!r) return;
    setDeck(r.deck);
    setVariants(r.variants);
    setSelectedId(el.id);
  }

  function onAddText() {
    if (deck) addNew(newTextElement(deck.ratio));
  }

  function onAddShape(kind: ShapeKind) {
    if (deck) addNew(newShape(kind, deck.ratio));
  }

  function onAddEmoji() {
    if (deck) addNew(newEmoji(deck.ratio));
  }

  // The finished upload becomes a picture on the slide that is showing now (it may not be the one that was showing when the file was chosen).
  function onPictureReady(file: UploadedPicture) {
    const { deck: d, variants: v, current: c } = latest.current;
    if (!d) return; // the maker started over meanwhile; the unused upload is cleaned up later
    const why = canAddPicture(d, c);
    if (why) {
      setUploadError(why);
      return;
    }
    const el = newPicture(file, d.ratio);
    const r = placeElement(d, v, c, el);
    if (!r) return;
    setDeck(r.deck);
    setVariants(r.variants);
    setSelectedId(el.id);
  }

  // The finished upload becomes the background of the slide that is showing now, in every remembered shape.
  function onBackgroundPictureReady(file: UploadedPicture) {
    const { deck: d, variants: v, current: c } = latest.current;
    if (!d) return;
    const made = withPictureBackground(d, c, file.id);
    if ("error" in made) {
      setBackgroundPictureError(made.error);
      return;
    }
    const r = editEverywhere(d, v, (x) => {
      const next = withPictureBackground(x, c, file.id);
      return "error" in next || next.deck === x ? null : next.deck;
    });
    if (!r) return;
    setDeck(r.deck);
    setVariants(r.variants);
  }

  async function onPickBackgroundPicture(file: File) {
    if (uploading !== null || drawing !== null) return;
    setBackgroundPictureError(null);
    setUploadError(null);
    setUploading("picture");
    setProgress(null);
    const result = await uploadPictureDirect(file, { onProgress: reportProgress });
    setUploading(null);
    setProgress(null);
    void refreshUsage();
    if (!result.ok) {
      setBackgroundPictureError(result.error);
      return;
    }
    onBackgroundPictureReady(result.value);
  }

  async function onPickPicture(file: File) {
    if (uploading !== null || drawing !== null) return;
    setUploadError(null);
    setUploading("picture");
    setProgress(null);
    const result = await uploadPictureDirect(file, { onProgress: reportProgress });
    setUploading(null);
    setProgress(null);
    void refreshUsage();
    if (!result.ok) {
      setUploadError(result.error);
      return;
    }
    onPictureReady(result.value);
  }

  // Same as a picture: the finished upload goes onto the slide that is showing now, sized from what the browser measured.
  function onVideoReady(file: { id: string; width: number; height: number }) {
    const { deck: d, variants: v, current: c } = latest.current;
    if (!d) return;
    const why = canAddVideo(d, c);
    if (why) {
      setUploadError(why);
      return;
    }
    const el = newVideo(file, d.ratio);
    const r = placeElement(d, v, c, el);
    if (!r) return;
    setDeck(r.deck);
    setVariants(r.variants);
    setSelectedId(el.id);
  }

  async function onPickVideo(file: File) {
    if (uploading !== null || drawing !== null) return;
    setUploadError(null);
    setUploading("video");
    setProgress(null);
    const result = await prepareVideo(file, { upload: (f) => uploadVideoDirect(f, { onProgress: reportProgress }) });
    setUploading(null);
    setProgress(null);
    void refreshUsage();
    if (!result.ok) {
      setUploadError(result.error);
      return;
    }
    onVideoReady(result.value);
  }

  function onText(value: string) {
    if (selected) apply((d) => setText(d, current, selected.id, value));
  }

  function onLayer(move: LayerMove) {
    if (selected) apply((d) => moveLayer(d, current, selected.id, move));
  }

  // Moving, resizing and turning change where things are, which means something different in every slide
  // shape, so the remembered shapes are forgotten: switching shape afterwards works from this layout.
  function onGeometry(id: string, box: Box) {
    if (!deck) return;
    const next = setBox(deck, current, id, box);
    if (!next) return;
    setDeck(next);
    setVariants({});
  }

  function onTransform(move: TransformMove) {
    if (!deck || !selected) return;
    onGeometry(selected.id, transformBox(selected, move, { width: 1000, height: 1000 / aspectOf(deck.ratio) }));
  }

  // Font, color, bold, italic and alignment mean the same in every slide shape, so they are applied to all
  // remembered shapes. The font size is a fraction of the slide width that was scaled when the shape changed,
  // so changing it forgets the remembered shapes, like moving does.
  function onStyle(patch: Partial<TextStyle>) {
    if (!deck || !selected) return;
    if ("size" in patch) {
      const next = setTextStyle(deck, current, selected.id, patch);
      if (!next) return;
      setDeck(next);
      setVariants({});
      return;
    }
    apply((d) => setTextStyle(d, current, selected.id, patch));
  }

  // Colors and "no fill / no border" mean the same in every slide shape. The border width is a fraction of the
  // slide width that is scaled when the shape changes, so changing it forgets the remembered shapes, like the font size.
  function onShapeStyle(patch: Partial<ShapeStyle>) {
    if (!deck || !selected) return;
    if ("strokeWidth" in patch) {
      const next = setShapeStyle(deck, current, selected.id, patch);
      if (!next) return;
      setDeck(next);
      setVariants({});
      return;
    }
    apply((d) => setShapeStyle(d, current, selected.id, patch));
  }

  function onStartDraw() {
    if (!deck || canStartDrawing(deck, current) !== null) return;
    setSelectedId(null);
    setPending(null);
    setDrawing([]);
  }

  // A finished path is simplified and kept for this drawing; it becomes part of the deck at "Done".
  function onPenPath(raw: number[]) {
    if (!deck || drawing === null) return;
    const stroke = finishStroke(deck, drawing, penColor, penPercent, raw, deck.ratio);
    if (stroke) setDrawing([...drawing, stroke]);
  }

  function onDrawDone() {
    if (!deck || drawing === null) return;
    if (drawing.length > 0) {
      const el = buildDrawing(drawing, deck.ratio);
      if (!el) return;
      addNew(el);
    }
    setDrawing(null);
  }

  function onDrawColor(hex: string) {
    if (selected) apply((d) => setDrawColor(d, current, selected.id, hex));
  }

  function onEmoji(emoji: string) {
    if (selected) apply((d) => setEmoji(d, current, selected.id, emoji));
  }

  function onBackground(bg: Background) {
    setBackgroundPictureError(null);
    apply((d) => setBackground(d, current, bg));
  }

  function onBackgroundAll(bg: Background) {
    apply((d) => setBackgroundAll(d, bg));
  }

  function onDelete() {
    if (!selected) return;
    if (apply((d) => removeElement(d, current, selected.id))) setSelectedId(null);
  }

  const kind = existing ? "edit" : "new";

  return (
    <form onSubmit={onSubmit} className={`${styles.editor} ${styles.studio}`} data-step={step}>
      <input type="hidden" name="deck" value={JSON.stringify(deck)} />
      {existing ? <input type="hidden" name="id" value={existing.id} /> : null}

      <div className={styles.workspace} data-step={step}>
        <div className={styles.head}>
          <DashboardBack />
          <h1 className={styles.headTitle}>{headTitle(kind)}</h1>
          <div className={styles.nameField}>
            <label htmlFor="title">Name</label>
            <input
              ref={titleInput}
              id="title"
              name="title"
              type="text"
              required
              maxLength={limits.titleMax}
              placeholder="Only you see this"
              aria-describedby="title-hint"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <span id="title-hint" hidden>
              Only you see this, on your dashboard.
            </span>
          </div>
        </div>

        {step === "design" ? (
          <>
            {/* The slide comes first in reading order, then the tools that work on it; the rails sit beside it on a wide screen. */}
            <div className={styles.stageCol}>
              <div className={styles.stageWrap}>
                <div className={styles.stage} style={{ "--ar": aspectOf(deck.ratio) } as CSSProperties} role="group" aria-label={`Slide ${current + 1} of ${count}`} data-testid="editor-stage">
                  <div className={styles.clip}>
                    <SlideCanvas key={current} deck={deck} slide={slide} mediaSrc={editorMediaSrc} />
                  </div>
                  {drawing === null ? (
                    <StageOverlay slide={slide} selectedId={selected?.id ?? null} onSelect={setSelectedId} onGeometry={onGeometry} />
                  ) : (
                    <DrawLayer strokes={drawing} color={penColor} widthPercent={penPercent} ratio={deck.ratio} blocked={canAddStroke(deck, drawing)} onPath={onPenPath} />
                  )}
                </div>
              </div>

              <fieldset className={`${styles.lockable} ${styles.box} ${styles.slidesCard}`} disabled={drawing !== null}>
                <div className={styles.field}>
                  <div className={styles.slidesHead}>
                    <span id="slides-label">Slides</span>
                    <span role="status" className={styles.hint}>
                      {count} of {LIMITS.slides} slides
                    </span>
                  </div>
                  <div className={styles.strip} role="group" aria-labelledby="slides-label">
                    {deck.slides.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        aria-current={i === current ? "true" : undefined}
                        onClick={() => {
                          setCurrent(i);
                          setSelectedId(null);
                          setPending(null);
                        }}
                      >
                        Slide {i + 1}
                      </button>
                    ))}
                    <button type="button" onClick={onAdd} disabled={count >= LIMITS.slides}>
                      Add slide
                    </button>
                    <span className={styles.spacer} />
                    {pending === "remove" ? (
                      <span role="group" aria-label="Confirm removing the slide" className={styles.confirm}>
                        Remove slide {current + 1}?{" "}
                        <button type="button" onClick={onRemove}>
                          Yes, remove it
                        </button>{" "}
                        <button type="button" onClick={() => setPending(null)}>
                          Keep it
                        </button>
                      </span>
                    ) : (
                      <button type="button" disabled={count <= 1} onClick={() => setPending("remove")}>
                        Remove slide {current + 1}
                      </button>
                    )}
                    {existing ? null : pending === "reset" ? (
                      <span role="group" aria-label="Confirm starting over" className={styles.confirm}>
                        Start over and lose your slides?{" "}
                        <button
                          type="button"
                          onClick={() => {
                            setDeck(null);
                            setVariants({});
                            setDrawing(null);
                            setSelectedId(null);
                            setPending(null);
                            setStep("design");
                          }}
                        >
                          Yes, start over
                        </button>{" "}
                        <button type="button" onClick={() => setPending(null)}>
                          Keep working
                        </button>
                      </span>
                    ) : (
                      <button type="button" onClick={() => setPending("reset")}>
                        Start over
                      </button>
                    )}
                  </div>
                </div>
              </fieldset>
              <StorageMeter usage={usage} />
            </div>

            <div className={styles.rail} data-side="right">
              {drawing === null ? (
                <AddTools deck={deck} slideIndex={current} onAddText={onAddText} onAddEmoji={onAddEmoji} onStartDraw={onStartDraw} onPickPicture={onPickPicture} onPickVideo={onPickVideo} uploading={uploading} progress={progress} uploadError={uploadError} />
              ) : (
                <DrawPanel
                  color={penColor}
                  percent={penPercent}
                  strokeCount={drawing.length}
                  blocked={canAddStroke(deck, drawing)}
                  onColor={setPenColor}
                  onPercent={(p) => setPenPercent(clampPen(p))}
                  onUndo={() => setDrawing(drawing.slice(0, -1))}
                  onClear={() => setDrawing([])}
                  onDone={onDrawDone}
                  onCancel={() => setDrawing(null)}
                />
              )}
              {drawing === null ? (
                <Inspector deck={deck} slideIndex={current} selected={selected} onSelect={setSelectedId} onText={onText} onLayer={onLayer} onTransform={onTransform} onStyle={onStyle} onDrawColor={onDrawColor} onShapeStyle={onShapeStyle} onEmoji={onEmoji} onDelete={onDelete} />
              ) : null}
            </div>
            <div className={styles.rail} data-side="left">
              <fieldset className={styles.lockable} disabled={drawing !== null}>
                <SlideSettings
                  disabled={drawing !== null}
                  animation={
                    <div className={styles.field}>
                      <span id="transition-label">How slides change</span>
                      <div className={styles.segment} role="group" aria-labelledby="transition-label" data-testid="transition-choice">
                        {TRANSITIONS.map((t) => (
                          <button key={t} type="button" aria-pressed={(deck.transition ?? "none") === t} onClick={() => onTransition(t)}>
                            {TRANSITION_LABELS[t]}
                          </button>
                        ))}
                      </div>
                      <span className={styles.hint}>How the next slide arrives when someone taps or swipes. People who choose reduced motion on their device see no animation.</span>
                    </div>
                  }
                  shape={
                    <div className={styles.field}>
                      <span id="shape-label">Choose a shape for every slide</span>
                      <div className={styles.segment} role="group" aria-labelledby="shape-label">
                        {RATIOS.map((r) => (
                          <button key={r} type="button" aria-pressed={deck.ratio === r} onClick={() => onRatio(r)}>
                            {r} {RATIO_LABELS[r]}
                          </button>
                        ))}
                      </div>
                      <span className={styles.hint}>All slides share one shape. Pick a shorter one and what is on them shrinks to fit; switch straight back and everything returns exactly as it was.</span>
                    </div>
                  }
                  background={<BackgroundPanel deck={deck} slideIndex={current} onBackground={onBackground} onBackgroundAll={onBackgroundAll} onPickPicture={onPickBackgroundPicture} uploading={uploading} pictureError={backgroundPictureError} />}
                />
              </fieldset>
              {drawing === null ? <ShapeTools deck={deck} slideIndex={current} onAddShape={onAddShape} /> : null}
              {drawing === null ? <ElementList deck={deck} slideIndex={current} selected={selected} onSelect={setSelectedId} /> : null}
            </div>

          </>
        ) : (
          <div className={styles.privacy}>
            <fieldset ref={privacyBox} tabIndex={-1} className={styles.limits}>
              <legend>Who can open it</legend>
              <div className={styles.limitFields}>
                <div className={styles.field}>
                  <label htmlFor="maxScans">Total views allowed</label>
                  <input id="maxScans" name="maxScans" type="number" required min={1} max={limits.maxScans} step={1} value={maxScans} onChange={(e) => setMaxScans(e.target.value)} />
                </div>
                <div className={styles.field}>
                  <label htmlFor="maxScansPerDevice">Views allowed per device</label>
                  <input id="maxScansPerDevice" name="maxScansPerDevice" type="number" required min={1} max={limits.maxScans} step={1} value={maxScansPerDevice} onChange={(e) => setMaxScansPerDevice(e.target.value)} />
                </div>
                <div className={styles.field}>
                  <label htmlFor="maxViewers">Different devices allowed</label>
                  <input id="maxViewers" name="maxViewers" type="number" required min={1} max={limits.maxViewers} step={1} value={maxViewers} onChange={(e) => setMaxViewers(e.target.value)} />
                </div>
              </div>
              <div className={styles.field}>
                <label htmlFor="allowDownload">
                  <input id="allowDownload" name="allowDownload" type="checkbox" checked={allowDownload} onChange={(e) => setAllowDownload(e.target.checked)} /> Let viewers save it to their device
                </label>
                <span className={styles.hint}>Viewers get a button that saves the whole surprise as one file they can open later, with its slides, pictures and videos. A saved copy stays on their device: deleting or revoking the surprise later cannot take it back. If this is off, there is no save button, but a screenshot or screen recording cannot be stopped.</span>
              </div>
            </fieldset>

            <div className={`${styles.box} ${styles.submitCard}`}>
              {existing ? (
                <p className={styles.hint} data-testid="edit-reset-notice">
                  Saving starts the count again: the {existing.scansUsed} {existing.scansUsed === 1 ? "view" : "views"} used and the {existing.viewersUsed} {existing.viewersUsed === 1 ? "device" : "devices"} seen so far are cleared, so people can open it again within the limits above. The QR stays the same.
                </p>
              ) : (
                <p className={styles.hint}>Next up: you will draw the QR that opens it.</p>
              )}
              {state?.error ? <p role="alert">{state.error}</p> : null}
              <button type="submit" disabled={submitting || problem !== null}>
                {existing ? (submitting ? "Saving..." : "Save changes") : submitting ? "Creating..." : "Create surprise"}
              </button>
            </div>
          </div>
        )}

        <div className={styles.next}>
          {step === "design" ? (
            <>
              <button ref={nextButton} type="button" className={styles.nextButton} onClick={goNext} disabled={problem !== null || drawing !== null || uploading !== null}>
                Next: who can open it {"\u2192"}
              </button>
              {problem ? (
                <p className={styles.problem} data-testid="deck-problem">
                  {problem}
                </p>
              ) : null}
            </>
          ) : (
            <button type="button" onClick={goBack}>
              {"\u2190"} Back to the slides
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
