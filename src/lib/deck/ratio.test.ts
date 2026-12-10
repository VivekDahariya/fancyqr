import { test } from "node:test";
import assert from "node:assert/strict";
import { GEOMETRY, RATIOS, type Ratio } from "./config.ts";
import { changeRatio } from "./ratio.ts";
import { aspectOf } from "./stage.ts";
import type { Deck, DeckElement } from "./types.ts";
import { parseDeck } from "./validate.ts";

const MEDIA = "11111111-1111-4111-8111-111111111111";
const MEDIA2 = "22222222-2222-4222-8222-222222222222";

function sample(ratio: Ratio): Deck {
  const b = (id: string, x: number, y: number, w: number, h: number, rotation = 0) => ({ id, x, y, w, h, rotation });
  const elements: DeckElement[] = [
    { ...b("t", 0.1, 0.1, 0.8, 0.2, 10), type: "text", text: "Hi", font: "poppins", size: 0.08, color: "#112233", bold: true, italic: false, align: "center" },
    { ...b("s", 0.2, 0.4, 0.3, 0.3), type: "shape", shape: "heart", fill: "#ff0000", stroke: "#000000", strokeWidth: 0.01 },
    { ...b("l", 0.1, 0.8, 0.5, 0.02), type: "shape", shape: "line", fill: null, stroke: "#0000ff", strokeWidth: 0.006 },
    { ...b("e", 0.6, 0.4, 0.2, 0.2), type: "emoji", emoji: "🎉" },
    { ...b("d", 0.55, 0.65, 0.3, 0.3), type: "draw", strokes: [{ color: "#ff00ff", width: 0.05, points: [0.1, 0.1, 0.9, 0.9] }] },
    { ...b("i", 0.05, 0.05, 0.3, 0.3), type: "image", mediaId: MEDIA },
    { ...b("v", 0.4, 0.05, 0.3, 0.3), type: "video", mediaId: MEDIA2 },
  ];
  return {
    v: 1,
    ratio,
    slides: [
      { background: { kind: "gradient", from: "#ff0000", to: "#0000ff", angle: 90 }, elements },
      { background: { kind: "solid", color: "#ffffff" }, elements: [] },
    ],
  };
}

const heightUnits = (r: Ratio) => 1 / aspectOf(r);
const centre = (e: DeckElement) => ({ cx: e.x + e.w / 2, cy: e.y + e.h / 2 });
const near = (a: number, b: number, tol = 1e-4) => Math.abs(a - b) <= tol;

test("ratio: the same shape returns the same deck", () => {
  const d = sample("1:1");
  assert.equal(changeRatio(d, "1:1"), d);
});

test("ratio: the result is always a valid deck, for every pair of shapes", () => {
  for (const from of RATIOS) {
    for (const to of RATIOS) {
      const out = changeRatio(sample(from), to);
      assert.equal(out.ratio, to);
      const parsed = parseDeck(out);
      assert.ok(parsed.ok, `${from} -> ${to}: ${parsed.ok ? "" : parsed.error}`);
      assert.deepEqual(parsed.ok && parsed.value, out, "already clean: the validator changes nothing");
    }
  }
});

test("ratio: the input deck is never changed", () => {
  const d = sample("1:1");
  const before = JSON.stringify(d);
  changeRatio(d, "16:9");
  changeRatio(d, "9:16");
  assert.equal(JSON.stringify(d), before);
});

test("ratio: every element keeps its centre (same relative spot), type, id, rotation and content", () => {
  for (const from of RATIOS) {
    for (const to of RATIOS) {
      const a = sample(from);
      const b = changeRatio(a, to);
      a.slides[0].elements.forEach((el, i) => {
        const out = b.slides[0].elements[i];
        assert.equal(out.id, el.id);
        assert.equal(out.type, el.type);
        assert.equal(out.rotation, el.rotation);
        assert.ok(near(centre(out).cx, centre(el).cx) && near(centre(out).cy, centre(el).cy), `${from}->${to} ${el.id}`);
        if (el.type === "text" && out.type === "text") assert.equal(out.text, el.text);
        if (el.type === "image" && out.type === "image") assert.equal(out.mediaId, el.mediaId);
        if (el.type === "draw" && out.type === "draw") assert.deepEqual(out.strokes, el.strokes);
      });
    }
  }
});

test("ratio: an element keeps its own proportions (shape in real pixels) when nothing hits a size limit", () => {
  for (const from of RATIOS) {
    for (const to of RATIOS) {
      const a = sample(from);
      const b = changeRatio(a, to);
      for (const id of ["t", "s", "e", "d", "i", "v"]) {
        const x = a.slides[0].elements.find((e) => e.id === id)!;
        const y = b.slides[0].elements.find((e) => e.id === id)!;
        const before = x.w / (x.h * heightUnits(from));
        const after = y.w / (y.h * heightUnits(to));
        assert.ok(near(before, after, 1e-3), `${from}->${to} ${id}: ${before} vs ${after}`);
      }
    }
  }
});

test("ratio: a shorter stage shrinks the layout by the height ratio; a taller one never enlarges anything", () => {
  const sq = sample("1:1");
  const wide = changeRatio(sq, "16:9"); // 16:9 is 0.5625 as tall as a square
  assert.ok(near(wide.slides[0].elements[0].w, 0.8 * 0.5625));
  assert.ok(near(wide.slides[0].elements[0].h, 0.2), "height fraction is unchanged when everything shrinks with the stage");
  const t = wide.slides[0].elements[0];
  assert.ok(t.type === "text" && near(t.size, 0.08 * 0.5625));

  const tall = changeRatio(sq, "9:16");
  assert.ok(near(tall.slides[0].elements[0].w, 0.8), "width fraction is unchanged on a taller stage");
  assert.ok(near(tall.slides[0].elements[0].h, 0.2 * 0.5625), "its height fraction shrinks because the stage grew");
  for (const el of tall.slides[0].elements) {
    const orig = sq.slides[0].elements.find((e) => e.id === el.id)!;
    assert.ok(el.w <= orig.w + 1e-9 && el.h <= orig.h + 1e-9);
  }
});

test("ratio: shape borders shrink with the layout and a visible line never becomes invisible", () => {
  const wide = changeRatio(sample("1:1"), "16:9");
  const heart = wide.slides[0].elements.find((e) => e.id === "s");
  assert.ok(heart?.type === "shape" && near(heart.strokeWidth, 0.01 * 0.5625));

  // The thinnest border (0.00001) times the strongest shrink (9:16 -> 16:9 is 0.316) would round to 0,
  // and a line with no border is invalid, so the border must stop at a small visible minimum.
  const thin = sample("9:16");
  const line = thin.slides[0].elements.find((e) => e.id === "l");
  assert.ok(line?.type === "shape");
  if (line?.type === "shape") line.strokeWidth = 0.00001;
  const thinOut = changeRatio(thin, "16:9");
  const out = thinOut.slides[0].elements.find((e) => e.id === "l");
  assert.ok(out?.type === "shape" && out.strokeWidth > 0);
  assert.ok(parseDeck(thinOut).ok);

  const noBorder = sample("1:1");
  const h = noBorder.slides[0].elements.find((e) => e.id === "s");
  if (h?.type === "shape") {
    h.stroke = null;
    h.strokeWidth = 0;
  }
  const o2 = changeRatio(noBorder, "9:16").slides[0].elements.find((e) => e.id === "s");
  assert.ok(o2?.type === "shape" && o2.strokeWidth === 0 && o2.stroke === null);
});

test("ratio: tiny elements and tiny text stop at the minimums instead of becoming invalid", () => {
  const d = sample("1:1");
  d.slides[0].elements = [
    { id: "tiny", type: "emoji", emoji: "🎉", x: 0.5, y: 0.5, w: GEOMETRY.sizeMin, h: GEOMETRY.sizeMin, rotation: 0 },
    { id: "txt", type: "text", text: "a", font: "bebas", size: GEOMETRY.fontSizeMin, color: "#000000", bold: false, italic: false, align: "left", x: 0.1, y: 0.1, w: 0.2, h: 0.05, rotation: 0 },
  ];
  for (const to of RATIOS) {
    const out = changeRatio(d, to);
    const parsed = parseDeck(out);
    assert.ok(parsed.ok, `${to}: ${parsed.ok ? "" : parsed.error}`);
    for (const el of out.slides[0].elements) assert.ok(el.w >= GEOMETRY.sizeMin && el.h >= GEOMETRY.sizeMin);
  }
});

test("ratio: backgrounds and empty slides carry over and are copies", () => {
  const a = sample("1:1");
  const b = changeRatio(a, "9:16");
  assert.deepEqual(b.slides[0].background, a.slides[0].background);
  assert.deepEqual(b.slides[1], a.slides[1]);
  assert.notEqual(b.slides[0].background, a.slides[0].background);
  assert.notEqual(b.slides[1], a.slides[1]);
});

test("ratio: elements placed outside the stage stay within the allowed bounds", () => {
  const d = sample("9:16");
  d.slides[0].elements = [
    { id: "far", type: "emoji", emoji: "🎉", x: GEOMETRY.posMax - 0.1, y: GEOMETRY.posMin, w: 0.1, h: 0.1, rotation: 0 },
  ];
  for (const to of RATIOS) {
    const out = changeRatio(d, to);
    assert.ok(parseDeck(out).ok);
  }
});
