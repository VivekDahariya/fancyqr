"use client";

import { createElement, useRef, useState } from "react";
import { TRANSITION_MS } from "../../lib/deck/config.ts";
import { buildSurpriseParts, MEDIA_PLACEHOLDER, type EmbeddedMedia, type SavedClasses } from "../../lib/deck/export/build.ts";
import { deckCodepoints, embedFontSource, pickFontUrl, usedFontFamilies, wantFontFace } from "../../lib/deck/export/fonts.ts";
import { saveableFiles } from "../../lib/deck/save-links.ts";
import { aspectOf, transitionOf } from "../../lib/deck/stage.ts";
import type { Deck } from "../../lib/deck/types.ts";
import viewerStyles from "./deck-viewer.module.css";
import slideStyles from "./slide-view.module.css";
import { SlideCanvas } from "./slide-view.tsx";

// Saving a whole surprise as one file. Everything happens in the viewer's own browser: the slides are drawn exactly as
// they are shown (the same components and the same styles), the pictures and videos are taken from the same download
// address the single-file Save links used (so the maker's limits and the download allowance still apply), and all of it
// is written into one HTML file that needs no website. It is all or nothing: if any piece is missing, no file is made.

/** Pictures and videos together, before they are written as text (which makes them a third larger). */
export const MAX_SAVE_MEDIA_BYTES = 130 * 1024 * 1024;

/** Read in slices of this size (a multiple of 3, so each slice's base64 joins the next without padding in between). */
const SLICE_BYTES = 3 * 1024 * 1024;

export class SaveError extends Error {}

const CLASSES: SavedClasses = {
  viewer: viewerStyles.viewer,
  stage: viewerStyles.stage,
  nav: viewerStyles.nav,
  dots: viewerStyles.dots,
  dot: viewerStyles.dot,
  dotActive: viewerStyles.dotActive,
  layer: viewerStyles.layer,
  top: viewerStyles.layerTop,
  below: viewerStyles.layerBelow,
  off: viewerStyles.layerOff,
  enter: { fade: viewerStyles.enterFade, "slide-next": viewerStyles.enterSlideNext, "slide-prev": viewerStyles.enterSlidePrev, zoom: viewerStyles.enterZoom },
  playButton: slideStyles.playButton,
  playing: slideStyles.playing,
  missing: slideStyles.missing,
};

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new SaveError("A file could not be read."));
    reader.readAsDataURL(blob);
  });
}

async function toBase64Pieces(blob: Blob): Promise<string[]> {
  const out: string[] = [];
  for (let at = 0; at < blob.size; at += SLICE_BYTES) {
    const url = await readAsDataUrl(blob.slice(at, at + SLICE_BYTES));
    out.push(url.slice(url.indexOf(",") + 1));
  }
  return out;
}

async function fetchMedia(id: string, spent: { bytes: number }): Promise<EmbeddedMedia> {
  let res: Response;
  try {
    res = await fetch(`/api/media/${id}/download`, { credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new SaveError("The connection dropped. Check it and try again.");
  }
  if (res.status === 429) throw new SaveError("Too many downloads just now. Wait a few minutes and try again.");
  if (!res.ok) throw new SaveError("This surprise can no longer be saved.");
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && spent.bytes + declared > MAX_SAVE_MEDIA_BYTES) throw new SaveError("This surprise is too large to save as one file.");
  const mime = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  let blob: Blob;
  try {
    blob = await res.blob();
  } catch {
    throw new SaveError("The connection dropped. Check it and try again.");
  }
  spent.bytes += blob.size;
  if (spent.bytes > MAX_SAVE_MEDIA_BYTES) throw new SaveError("This surprise is too large to save as one file.");
  return { id, mime, base64: await toBase64Pieces(blob) };
}

/** All of this page's styles as text, with the fonts the deck's text needs written into the styles as data. */
async function collectCss(deck: Deck): Promise<string> {
  const families = usedFontFamilies(deck);
  const codepoints = deckCodepoints(deck);
  const fontData = new Map<string, Promise<string>>();
  const pieces: Array<string | Promise<string>> = [];

  // A font's address is written relative to the style sheet it is in, so it is read against that sheet's own address.
  async function embedded(rule: string, base: string): Promise<string> {
    const url = pickFontUrl(rule);
    if (url === null) throw new SaveError("A font could not be found.");
    if (url.startsWith("data:")) return rule;
    const absolute = new URL(url, base);
    if (absolute.origin !== location.origin) throw new SaveError("A font is not from this site.");
    let data = fontData.get(absolute.href);
    if (!data) {
      data = (async () => {
        const res = await fetch(absolute.href, { credentials: "same-origin" });
        if (!res.ok) throw new SaveError("A font could not be loaded.");
        const url64 = await readAsDataUrl(await res.blob());
        return `data:font/woff2;base64,${url64.slice(url64.indexOf(",") + 1)}`;
      })();
      fontData.set(absolute.href, data);
    }
    return embedFontSource(rule, await data);
  }

  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      // A style sheet from another website cannot be read; this site loads none, so there is nothing of ours to lose.
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSImportRule) continue;
      if (rule instanceof CSSFontFaceRule) {
        if (wantFontFace(rule.cssText, families, codepoints)) pieces.push(embedded(rule.cssText, sheet.href ?? location.href));
        continue;
      }
      pieces.push(rule.cssText);
    }
  }
  return (await Promise.all(pieces)).join("\n");
}

/** Makes the file: one HTML page holding the whole surprise. Throws SaveError with a message for the person, and makes nothing, on any problem. */
export async function buildSavedSurprise(deck: Deck): Promise<Blob> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  // lowPriority: React adds a "preload this picture" link ahead of the markup for every picture that is not low priority;
  // a saved copy loads nothing from an address, so it must not have those links.
  const slides = deck.slides.map((slide) => renderToStaticMarkup(createElement(SlideCanvas, { deck, slide, mediaSrc: (id: string) => `${MEDIA_PLACEHOLDER}${id}`, playable: true, lowPriority: true })));
  const css = await collectCss(deck);
  const spent = { bytes: 0 };
  const media: EmbeddedMedia[] = [];
  for (const f of saveableFiles(deck)) media.push(await fetchMedia(f.id, spent));
  let parts: string[];
  try {
    parts = buildSurpriseParts({
      title: "A surprise for you",
      css,
      aspect: aspectOf(deck.ratio),
      slides,
      config: { count: deck.slides.length, transition: transitionOf(deck), transitionMs: TRANSITION_MS, classes: CLASSES },
      media,
    });
  } catch (e) {
    // The person gets a plain message; the exact reason goes to the browser's console, for whoever has to look into it.
    console.error("Saving the surprise failed:", e);
    throw new SaveError("This surprise could not be put into one file.");
  }
  return new Blob(parts, { type: "text/html;charset=utf-8" });
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

type State = { kind: "idle" } | { kind: "working" } | { kind: "done"; size: number } | { kind: "failed"; message: string };

/** The one button that saves the whole surprise. Shown only when the maker allowed saving. */
export function SaveSurprise({ deck }: { deck: Deck }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const busy = useRef(false);

  async function save() {
    if (busy.current) return;
    busy.current = true;
    setState({ kind: "working" });
    try {
      const blob = await buildSavedSurprise(deck);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "surprise.html";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState({ kind: "done", size: blob.size });
    } catch (e) {
      setState({ kind: "failed", message: e instanceof SaveError ? e.message : "The surprise could not be saved. Please try again." });
    } finally {
      busy.current = false;
    }
  }

  return (
    <>
      <button type="button" className="fq-btn" onClick={save} disabled={state.kind === "working"} aria-busy={state.kind === "working"}>
        {state.kind === "working" ? "Preparing your file…" : "Save the whole surprise"}
      </button>
      {state.kind === "done" ? (
        <p role="status" className="fq-muted">
          Saved as surprise.html ({megabytes(state.size)}). Open it in any web browser, no internet needed.
        </p>
      ) : null}
      {state.kind === "failed" ? (
        <p role="alert" className="fq-error">
          {state.message}
        </p>
      ) : null}
    </>
  );
}
