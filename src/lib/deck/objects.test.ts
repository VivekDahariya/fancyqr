import { test } from "node:test";
import assert from "node:assert/strict";
import { GEOMETRY, LIMITS, RATIOS, SHAPE_KINDS } from "./config.ts";
import { addElement, newTextElement } from "./elements.ts";
import { DEFAULT_EMOJI, EMOJI_GROUPS, SHAPE_LABELS, canAddElement, isLineShape, isValidEmoji, newEmoji, newShape, setEmoji, setShapeStyle } from "./objects.ts";
import { aspectOf } from "./stage.ts";
import { editEverywhere } from "./variants.ts";
import { emptyDeck, parseDeck } from "./validate.ts";
import type { Deck, ShapeElement } from "./types.ts";

function deckWith(...els: Deck["slides"][number]["elements"]): Deck {
  const d = emptyDeck();
  d.slides[0].elements = els;
  return d;
}
const asShape = (d: Deck, i = 0) => d.slides[0].elements[i] as ShapeElement;

test("objects: every shape kind has a label and line shapes are lines and arrows", () => {
  assert.deepEqual(Object.keys(SHAPE_LABELS).sort(), [...SHAPE_KINDS].sort());
  assert.deepEqual(SHAPE_KINDS.filter(isLineShape).sort(), ["arrow", "line"]);
});

test("objects: every new shape is valid, inside the stage, centred and has a visible look, in every slide shape", () => {
  for (const ratio of RATIOS) {
    for (const kind of SHAPE_KINDS) {
      const el = newShape(kind, ratio);
      const d = { ...emptyDeck(), ratio };
      d.slides[0].elements = [el];
      assert.ok(parseDeck(d).ok, `${kind} ${ratio}`);
      assert.ok(el.x >= 0 && el.y >= 0 && el.x + el.w <= 1 + 1e-9 && el.y + el.h <= 1 + 1e-9, `${kind} ${ratio} inside`);
      assert.ok(Math.abs(el.x + el.w / 2 - 0.5) < 1e-4 && Math.abs(el.y + el.h / 2 - 0.5) < 1e-4, `${kind} ${ratio} centred`);
      if (isLineShape(kind)) {
        assert.equal(el.fill, null);
        assert.ok(el.stroke !== null && el.strokeWidth > 0);
      } else {
        assert.ok(el.fill !== null);
      }
    }
  }
});

test("objects: shapes with an inside are as wide as they are tall on the screen, an arrow is twice as wide, a line is thin", () => {
  for (const ratio of RATIOS) {
    const aspect = aspectOf(ratio);
    for (const kind of ["rect", "circle", "triangle", "heart", "star"] as const) {
      const el = newShape(kind, ratio);
      assert.ok(Math.abs((el.w / el.h) * aspect - 1) < 0.01, `${kind} ${ratio}`);
    }
    const arrow = newShape("arrow", ratio);
    assert.ok(Math.abs((arrow.w / arrow.h) * aspect - 2) < 0.01, ratio);
    const line = newShape("line", ratio);
    assert.ok((line.w / line.h) * aspect > 5, ratio);
  }
});

test("objects: shapes get different ids", () => {
  assert.notEqual(newShape("rect", "1:1").id, newShape("rect", "1:1").id);
  assert.notEqual(newEmoji("1:1").id, newEmoji("1:1").id);
});

test("objects: a new emoji is valid and centred in every slide shape", () => {
  for (const ratio of RATIOS) {
    const el = newEmoji(ratio);
    const d = { ...emptyDeck(), ratio };
    d.slides[0].elements = [el];
    assert.ok(parseDeck(d).ok, ratio);
    assert.equal(el.emoji, DEFAULT_EMOJI);
    assert.ok(Math.abs(el.x + el.w / 2 - 0.5) < 1e-4 && Math.abs(el.y + el.h / 2 - 0.5) < 1e-4);
    assert.ok(el.y >= 0 && el.y + el.h <= 1);
  }
  assert.equal(newEmoji("1:1", "🎉").emoji, "🎉");
});

test("objects: all offered emoji are valid, single, and distinct", () => {
  const all = EMOJI_GROUPS.flatMap((g) => g.emoji);
  assert.ok(all.length >= 50);
  assert.equal(new Set(all).size, all.length);
  for (const e of all) assert.ok(isValidEmoji(e), e);
  assert.ok(isValidEmoji(DEFAULT_EMOJI));
  assert.equal(new Set(EMOJI_GROUPS.map((g) => g.name)).size, EMOJI_GROUPS.length);
});

test("objects: isValidEmoji accepts one emoji (also with joiners, flags, skin tones) and nothing else", () => {
  for (const ok of ["😀", "❤️", "👍🏽", "👨‍👩‍👧", "🇮🇳", "✌️"]) assert.ok(isValidEmoji(ok), ok);
  for (const bad of ["", "a", "ab", "😀😀", "😀a", " 😀", "<script>", "😀\n", "\uD83D", 5, null, undefined, {}, "x".repeat(40), "😀".repeat(20)]) assert.equal(isValidEmoji(bad), false, JSON.stringify(bad));
});

test("objects: canAddElement refuses only when the slide is full", () => {
  const d = emptyDeck();
  assert.equal(canAddElement(d, 0), null);
  assert.ok(canAddElement(d, 3));
  const full = deckWith(...Array.from({ length: LIMITS.elementsPerSlide }, () => ({ ...newTextElement("1:1") })));
  assert.match(canAddElement(full, 0) ?? "", /at most 20/);
  const almost = deckWith(...Array.from({ length: LIMITS.elementsPerSlide - 1 }, () => newEmoji("1:1")));
  assert.equal(canAddElement(almost, 0), null);
});

test("objects: addElement places a shape on top, and the deck stays valid", () => {
  const d = deckWith(newEmoji("1:1"));
  const out = addElement(d, 0, newShape("star", "1:1"));
  assert.ok(out);
  assert.equal(out.slides[0].elements.length, 2);
  assert.equal((out.slides[0].elements[1] as ShapeElement).shape, "star");
  assert.ok(parseDeck(out).ok);
});

test("objects: setShapeStyle changes fill, border and width, lowercasing colors, without touching the input", () => {
  const s = { ...newShape("star", "1:1"), id: "s" };
  const d = deckWith(s);
  const before = JSON.stringify(d);
  const out = setShapeStyle(d, 0, "s", { fill: "#FACC15", stroke: "#111827", strokeWidth: 0.03 });
  assert.ok(out);
  assert.equal(JSON.stringify(d), before);
  assert.deepEqual([asShape(out).fill, asShape(out).stroke, asShape(out).strokeWidth], ["#facc15", "#111827", 0.03]);
  assert.ok(parseDeck(out).ok);
});

test("objects: a shape can lose its fill if it keeps a border, or its border if it keeps a fill, but not both", () => {
  const s = { ...newShape("circle", "1:1"), id: "s", stroke: "#111827" };
  const d = deckWith(s);
  const noFill = setShapeStyle(d, 0, "s", { fill: null });
  assert.ok(noFill);
  assert.equal(asShape(noFill).fill, null);
  assert.equal(setShapeStyle(noFill, 0, "s", { stroke: null }), null, "would be invisible");
  assert.equal(setShapeStyle(noFill, 0, "s", { strokeWidth: 0 }), null, "a zero-width border is invisible too");
  const noBorder = setShapeStyle(d, 0, "s", { stroke: null });
  assert.ok(noBorder);
  assert.equal(asShape(noBorder).stroke, null);
  assert.equal(setShapeStyle(noBorder, 0, "s", { fill: null }), null);
  assert.ok(parseDeck(noFill).ok && parseDeck(noBorder).ok);
});

test("objects: a line or arrow always keeps a visible border and never gets a fill", () => {
  for (const kind of ["line", "arrow"] as const) {
    const d = deckWith({ ...newShape(kind, "1:1"), id: "l" });
    assert.equal(setShapeStyle(d, 0, "l", { stroke: null }), null, kind);
    assert.equal(setShapeStyle(d, 0, "l", { strokeWidth: 0 }), null, kind);
    assert.equal(setShapeStyle(d, 0, "l", { fill: "#ff0000" }), null, kind);
    const ok = setShapeStyle(d, 0, "l", { stroke: "#ef4444", strokeWidth: 0.05 });
    assert.ok(ok, kind);
    assert.ok(parseDeck(ok).ok, kind);
  }
});

test("objects: setShapeStyle refuses bad values, unknown fields, other elements and no-op changes", () => {
  const s = { ...newShape("heart", "1:1"), id: "s" };
  const d = deckWith(s, newEmoji("1:1"));
  for (const patch of [{ fill: "red" }, { fill: "#fff" }, { fill: 5 }, { fill: undefined }, { stroke: "x" }, { strokeWidth: -0.1 }, { strokeWidth: GEOMETRY.shapeStrokeMax + 0.01 }, { strokeWidth: NaN }, { strokeWidth: "0.1" }, { nope: 1 }]) {
    assert.equal(setShapeStyle(d, 0, "s", patch as never), null, JSON.stringify(patch));
  }
  assert.equal(setShapeStyle(d, 0, "s", { fill: "#ec4899" }), null, "same value");
  assert.equal(setShapeStyle(d, 0, "s", {}), null, "empty change");
  assert.equal(setShapeStyle(d, 0, "nope", { fill: "#000000" }), null);
  assert.equal(setShapeStyle(d, 7, "s", { fill: "#000000" }), null);
  assert.equal(setShapeStyle(d, 0, d.slides[0].elements[1].id, { fill: "#000000" }), null, "an emoji has no fill");
  assert.equal(setShapeStyle(d, 0, "s", { fill: "#000000", stroke: "bad" }), null, "one bad field means no change");
  assert.equal(setShapeStyle(d, 0, "s", { fill: "#000000", nope: 1 } as never), null, "an unknown field means no change at all");
  const rounded = setShapeStyle(d, 0, "s", { strokeWidth: 0.0123456789 });
  assert.ok(rounded);
  assert.equal(asShape(rounded).strokeWidth, 0.01235, "widths are kept to five decimals");
});

test("objects: setEmoji changes the sticker, refuses anything that is not exactly one emoji", () => {
  const e = { ...newEmoji("1:1"), id: "e" };
  const d = deckWith(e, { ...newShape("rect", "1:1"), id: "r" });
  const out = setEmoji(d, 0, "e", "🎂");
  assert.ok(out);
  assert.equal((out.slides[0].elements[0] as { emoji: string }).emoji, "🎂");
  assert.ok(parseDeck(out).ok);
  for (const bad of ["", "ab", "😀😀", "<b>", "😀 ", "\u0000"]) assert.equal(setEmoji(d, 0, "e", bad), null, JSON.stringify(bad));
  assert.equal(setEmoji(d, 0, "e", DEFAULT_EMOJI), null, "same emoji");
  assert.equal(setEmoji(d, 0, "r", "🎂"), null, "not a sticker");
  assert.equal(setEmoji(d, 0, "zzz", "🎂"), null);
  assert.equal(setEmoji(d, 4, "e", "🎂"), null);
});

test("objects: setEmoji works even while another text box is empty (which cannot be saved yet)", () => {
  const t = { ...newTextElement("1:1"), id: "t", text: "" };
  const d = deckWith(t, { ...newEmoji("1:1"), id: "e" });
  assert.ok(setEmoji(d, 0, "e", "🎂"));
});

test("objects: shape and emoji edits apply to every remembered slide shape", () => {
  const sq = deckWith({ ...newShape("star", "1:1"), id: "s" }, { ...newEmoji("1:1"), id: "e" });
  const wide = { ...deckWith({ ...newShape("star", "16:9"), id: "s" }, { ...newEmoji("16:9"), id: "e" }), ratio: "16:9" as const };
  const r1 = editEverywhere(sq, { "16:9": wide }, (d) => setShapeStyle(d, 0, "s", { fill: "#0ea5e9" }));
  assert.ok(r1);
  assert.equal(asShape(r1.deck).fill, "#0ea5e9");
  assert.equal(asShape(r1.variants["16:9"]!).fill, "#0ea5e9");
  const r2 = editEverywhere(r1.deck, r1.variants, (d) => setEmoji(d, 0, "e", "🌈"));
  assert.ok(r2);
  assert.equal((r2.variants["16:9"]!.slides[0].elements[1] as { emoji: string }).emoji, "🌈");
});
