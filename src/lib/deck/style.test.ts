import { test } from "node:test";
import assert from "node:assert/strict";
import { ALIGNS, FONT_IDS, GEOMETRY } from "./config.ts";
import { newTextElement } from "./elements.ts";
import { FONT_NAMES, PALETTE, cleanBackground, luminance, normaliseColor, setBackground, setBackgroundAll, setTextStyle, toGradient, toSolid } from "./style.ts";
import { editEverywhere } from "./variants.ts";
import { addSlide } from "./edit.ts";
import { emptyDeck, parseDeck } from "./validate.ts";
import type { Background, Deck } from "./types.ts";

function deckWithText(): Deck {
  const d = emptyDeck();
  d.slides[0].elements = [{ ...newTextElement("1:1"), id: "t" }];
  return d;
}

test("style: the palette has sixteen distinct, valid, lowercase colors with names", () => {
  assert.equal(PALETTE.length, 16);
  assert.equal(new Set(PALETTE.map((c) => c.hex)).size, 16);
  assert.equal(new Set(PALETTE.map((c) => c.name)).size, 16);
  for (const c of PALETTE) {
    assert.match(c.hex, /^#[0-9a-f]{6}$/);
    assert.ok(c.name.length > 0);
  }
});

test("style: every font has a display name", () => {
  assert.deepEqual(Object.keys(FONT_NAMES).sort(), [...FONT_IDS].sort());
});

test("style: normaliseColor accepts #rrggbb and lowercases it, nothing else", () => {
  assert.equal(normaliseColor("#AABBCC"), "#aabbcc");
  for (const bad of ["red", "#abc", "#abcdefg", "abcdef", "#abcdef ", "", null, undefined, 5, {}, "rgb(0,0,0)", "#12345678"]) assert.equal(normaliseColor(bad), null, String(bad));
});

test("style: setTextStyle changes only the asked fields and does not touch the input", () => {
  const d = deckWithText();
  const before = JSON.stringify(d);
  const out = setTextStyle(d, 0, "t", { font: "pacifico", color: "#EF4444", bold: true });
  assert.ok(out);
  assert.equal(JSON.stringify(d), before);
  const el = out.slides[0].elements[0];
  assert.equal(el.type, "text");
  if (el.type !== "text") return;
  assert.equal(el.font, "pacifico");
  assert.equal(el.color, "#ef4444");
  assert.equal(el.bold, true);
  assert.equal(el.italic, false);
  assert.equal(el.text, "Your text");
  assert.ok(parseDeck(out).ok);
});

test("style: every font, alignment and the size limits are accepted", () => {
  const d = deckWithText();
  let cur = d;
  for (const f of FONT_IDS) {
    const out = setTextStyle(cur, 0, "t", { font: f });
    if (out) cur = out;
    assert.equal((cur.slides[0].elements[0] as { font: string }).font, f);
  }
  for (const a of ALIGNS) {
    const out = setTextStyle(d, 0, "t", { align: a });
    assert.ok(out || a === "center");
  }
  assert.ok(setTextStyle(d, 0, "t", { size: GEOMETRY.fontSizeMin }));
  assert.ok(setTextStyle(d, 0, "t", { size: GEOMETRY.fontSizeMax }));
});

test("style: setTextStyle refuses unknown values, a missing box and non-text elements", () => {
  const d = deckWithText();
  const bad: Partial<Record<string, unknown>>[] = [
    { font: "comic" }, { font: "" }, { font: 3 }, { align: "justify" }, { align: null }, { size: 0 }, { size: -1 }, { size: GEOMETRY.fontSizeMax + 0.01 }, { size: NaN }, { size: "0.1" },
    { color: "red" }, { color: "#fff" }, { color: 5 }, { bold: "yes" }, { bold: 1 }, { italic: null }, { nope: true }, { font: "poppins", nope: 1 },
  ];
  for (const patch of bad) assert.equal(setTextStyle(d, 0, "t", patch as never), null, JSON.stringify(patch));
  assert.equal(setTextStyle(d, 0, "missing", { bold: true }), null);
  assert.equal(setTextStyle(d, 5, "t", { bold: true }), null);
  const e = emptyDeck();
  e.slides[0].elements = [{ id: "e", type: "emoji", emoji: "🎉", x: 0.1, y: 0.1, w: 0.2, h: 0.2, rotation: 0 }];
  assert.equal(setTextStyle(e, 0, "e", { bold: true }), null);
});

test("style: a change that changes nothing, or an empty change, is refused", () => {
  const d = deckWithText();
  assert.equal(setTextStyle(d, 0, "t", {}), null);
  assert.equal(setTextStyle(d, 0, "t", { font: "poppins", bold: false, color: "#1F2937" }), null);
});

test("style: an invalid field in a patch means nothing is changed, even if other fields are fine", () => {
  const d = deckWithText();
  assert.equal(setTextStyle(d, 0, "t", { bold: true, color: "nope" }), null);
  assert.equal(setTextStyle(d, 0, "t", { bold: true, unknown: 1 } as never), null);
});

test("style: cleanBackground accepts a solid or a gradient, lowercased, and nothing else", () => {
  assert.deepEqual(cleanBackground({ kind: "solid", color: "#FFAA00" }), { kind: "solid", color: "#ffaa00" });
  assert.deepEqual(cleanBackground({ kind: "gradient", from: "#000000", to: "#FFFFFF", angle: 90 }), { kind: "gradient", from: "#000000", to: "#ffffff", angle: 90 });
  for (const bad of [null, undefined, 3, "x", {}, { kind: "image" }, { kind: "solid", color: "red" }, { kind: "gradient", from: "#000000", to: "#ffffff" }, { kind: "gradient", from: "#000000", to: "#ffffff", angle: 361 }, { kind: "gradient", from: "#000000", to: "#ffffff", angle: -1 }, { kind: "gradient", from: "#000000", to: "#ffffff", angle: NaN }, { kind: "gradient", from: "x", to: "#ffffff", angle: 0 }, { kind: "gradient", from: "#000000", to: "x", angle: 0 }, { kind: "gradient", from: "#000000", to: 5, angle: 0 }]) {
    assert.equal(cleanBackground(bad), null, JSON.stringify(bad));
  }
  // extra keys are dropped, not stored
  assert.deepEqual(cleanBackground({ kind: "solid", color: "#ffffff", extra: "<script>" }), { kind: "solid", color: "#ffffff" });
});

test("style: setBackground changes one slide only", () => {
  const d = addSlide(emptyDeck())!.deck;
  const out = setBackground(d, 1, { kind: "gradient", from: "#ef4444", to: "#facc15", angle: 45 });
  assert.ok(out);
  assert.deepEqual(out.slides[0].background, d.slides[0].background);
  assert.deepEqual(out.slides[1].background, { kind: "gradient", from: "#ef4444", to: "#facc15", angle: 45 });
  assert.ok(parseDeck(out).ok);
  assert.equal(setBackground(d, 1, d.slides[1].background), null);
  assert.equal(setBackground(d, 9, { kind: "solid", color: "#000000" }), null);
  assert.equal(setBackground(d, 0, { kind: "solid", color: "nope" }), null);
});

test("style: setBackgroundAll gives every slide the same background", () => {
  let d = addSlide(emptyDeck())!.deck;
  d = addSlide(d)!.deck;
  const bg: Background = { kind: "solid", color: "#0ea5e9" };
  const out = setBackgroundAll(d, bg);
  assert.ok(out);
  assert.ok(out.slides.every((s) => JSON.stringify(s.background) === JSON.stringify(bg)));
  assert.equal(setBackgroundAll(out, bg), null);
  assert.equal(setBackgroundAll(d, { kind: "solid", color: "x" }), null);
  const partly = setBackground(out, 1, { kind: "solid", color: "#000000" })!;
  assert.ok(setBackgroundAll(partly, bg));
});

test("style: luminance runs from 0 for black to 1 for white", () => {
  assert.equal(luminance("#000000"), 0);
  assert.ok(Math.abs(luminance("#ffffff") - 1) < 1e-9);
  assert.ok(luminance("#ffff00") > luminance("#0000ff"));
});

test("style: a solid becomes a gradient fading towards white (dark) or black (light) and back to its first color", () => {
  const dark = toGradient({ kind: "solid", color: "#1f2937" });
  assert.equal(dark.kind, "gradient");
  if (dark.kind !== "gradient") return;
  assert.equal(dark.from, "#1f2937");
  assert.equal(dark.angle, 135);
  assert.ok(luminance(dark.to) > luminance(dark.from));
  const light = toGradient({ kind: "solid", color: "#fff7ed" });
  if (light.kind !== "gradient") throw new Error("not a gradient");
  assert.ok(luminance(light.to) < luminance(light.from));
  assert.ok(cleanBackground(dark) && cleanBackground(light));
  assert.deepEqual(toSolid(dark), { kind: "solid", color: "#1f2937" });
  const g: Background = { kind: "gradient", from: "#111111", to: "#eeeeee", angle: 10 };
  assert.deepEqual(toGradient(g), g);
  assert.deepEqual(toSolid({ kind: "solid", color: "#123456" }), { kind: "solid", color: "#123456" });
  for (const c of PALETTE) assert.ok(cleanBackground(toGradient({ kind: "solid", color: c.hex })), c.hex);
});

test("style: a style edit applies to every remembered slide shape", () => {
  const d = deckWithText();
  const wide: Deck = { ...deckWithText(), ratio: "16:9" };
  const r = editEverywhere(d, { "16:9": wide }, (x) => setTextStyle(x, 0, "t", { font: "caveat", bold: true }));
  assert.ok(r);
  assert.equal((r.deck.slides[0].elements[0] as { font: string }).font, "caveat");
  assert.equal((r.variants["16:9"]!.slides[0].elements[0] as { font: string }).font, "caveat");
  assert.equal(r.variants["16:9"]!.ratio, "16:9");
});
