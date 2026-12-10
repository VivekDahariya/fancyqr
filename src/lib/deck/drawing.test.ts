import { test } from "node:test";
import assert from "node:assert/strict";
import { GEOMETRY, LIMITS, RATIOS } from "./config.ts";
import { MIN_SIZE } from "./geometry.ts";
import {
  DEFAULT_PEN_COLOR, MIN_POINT_GAP, PEN_MAX_PERCENT, PEN_MIN_PERCENT, addPoint, buildDrawing, canAddStroke, canStartDrawing, clampPen, drawColor, finishStroke, fitStroke, pointsLeft, setDrawColor, simplify, usedPoints,
  type PenStroke,
} from "./drawing.ts";
import { addElement } from "./elements.ts";
import { elementToRatio } from "./ratio.ts";
import { aspectOf } from "./stage.ts";
import { emptyDeck, parseDeck } from "./validate.ts";
import type { Deck, DrawElement } from "./types.ts";

const pen = (points: number[], width = 0.01, color = "#ef4444"): PenStroke => ({ color, width, points });
const line = (n: number, y = 0.5): number[] => Array.from({ length: n }, (_, i) => [i / (n - 1), y]).flat();
const wiggle = (n: number): number[] => Array.from({ length: n }, (_, i) => [i / (n - 1), 0.5 + 0.3 * Math.sin(i * 0.9)]).flat();
const smooth = (n: number): number[] => Array.from({ length: n }, (_, i) => [i / (n - 1), 0.5 + 0.3 * Math.sin((i / (n - 1)) * 12)]).flat();
function deckOf(ratio: "1:1" | "9:16" | "16:9", ...els: DrawElement[]): Deck {
  const d = { ...emptyDeck(), ratio };
  d.slides[0].elements = els;
  return d;
}

test("drawing: pen widths are clamped and the limits fit the saved format", () => {
  assert.equal(clampPen(0), PEN_MIN_PERCENT);
  assert.equal(clampPen(99), PEN_MAX_PERCENT);
  assert.equal(clampPen(2), 2);
  assert.equal(clampPen(NaN), 1);
  assert.ok(PEN_MIN_PERCENT / 100 >= GEOMETRY.penWidthMin);
});

test("drawing: addPoint skips points that are too close, keeps others, clamps to the slide, ignores junk", () => {
  let p = addPoint([], 0.5, 0.5, 1);
  assert.deepEqual(p, [0.5, 0.5]);
  assert.equal(addPoint(p, 0.5 + MIN_POINT_GAP / 2, 0.5, 1), p, "too close: same array");
  assert.equal(addPoint(p, 0.5, 0.5 + MIN_POINT_GAP / 2, 1), p);
  p = addPoint(p, 0.6, 0.5, 1);
  assert.deepEqual(p, [0.5, 0.5, 0.6, 0.5]);
  assert.deepEqual(addPoint([], -3, 9, 1), [0, 1], "clamped into the slide");
  assert.deepEqual(addPoint([], NaN, 0.5, 1), []);
  assert.deepEqual(addPoint([], 0.5, Infinity, 1), []);
  // distance is measured on the screen: on a wide slide a vertical step counts for less
  const wide = addPoint([0.5, 0.5], 0.5, 0.5 + MIN_POINT_GAP * 1.2, 16 / 9);
  assert.equal(wide.length, 2, "0.0024 of the height is only 0.0013 of the width on a wide slide");
  assert.equal(addPoint([0.5, 0.5], 0.5, 0.5 + MIN_POINT_GAP * 1.2, 9 / 16).length, 4, "but more on a portrait slide");
});

test("drawing: simplify keeps the ends, drops points on a straight line, keeps corners", () => {
  const straight = simplify(line(50), 1, 0.001);
  assert.deepEqual(straight, [0, 0.5, 1, 0.5]);
  const corner = simplify([0, 0, 0.5, 0, 1, 0, 1, 0.5, 1, 1], 1, 0.001);
  assert.deepEqual(corner, [0, 0, 1, 0, 1, 1]);
  assert.deepEqual(simplify([0.2, 0.2], 1, 0.1), [0.2, 0.2]);
  assert.deepEqual(simplify([0.2, 0.2, 0.3, 0.3], 1, 0.1), [0.2, 0.2, 0.3, 0.3]);
  // a path that returns to where it started still keeps its far point
  const loop = simplify([0.5, 0.5, 0.9, 0.5, 0.5, 0.5], 1, 0.001);
  assert.deepEqual(loop, [0.5, 0.5, 0.9, 0.5, 0.5, 0.5]);
});

test("drawing: simplify measures distance on the screen, not in slide fractions", () => {
  // a bump of 0.004 of the height: a visible 0.0071 widths on a wide... no: on 16:9 the height is 9/16 of the width
  const pts = [0, 0.5, 0.5, 0.5 + 0.004, 1, 0.5];
  assert.equal(simplify(pts, 16 / 9, 0.003).length, 4, "0.004 of the height is only 0.00225 widths: dropped");
  assert.equal(simplify(pts, 9 / 16, 0.003).length, 6, "on a portrait slide it is 0.0071 widths: kept");
});

test("drawing: simplify copes with thousands of points (no stack overflow) and never adds points", () => {
  const big = wiggle(30000);
  const out = simplify(big, 1, 0.0005);
  assert.ok(out.length <= big.length && out.length >= 4);
  assert.equal(out[0], big[0]);
  assert.equal(out[out.length - 1], big[big.length - 1]);
});

test("drawing: fitStroke rounds, drops repeats, keeps a dot, and fits the point limit", () => {
  assert.deepEqual(fitStroke([0.3, 0.4], 1, 500), [0.3, 0.4], "a tap is one point");
  assert.deepEqual(fitStroke([0.123456789, 0.5], 1, 500), [0.12346, 0.5]);
  assert.deepEqual(fitStroke([0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 1, 500), [0.5, 0.5], "repeats collapse to a dot");
  const out = fitStroke(wiggle(4000), 1, LIMITS.pointsPerStroke);
  assert.ok(out && out.length / 2 <= LIMITS.pointsPerStroke && out.length >= 4);
  const tight = fitStroke(wiggle(4000), 1, 20);
  assert.ok(tight && tight.length / 2 <= 20);
  assert.equal(fitStroke(wiggle(100), 1, 0), null);
  assert.equal(fitStroke([], 1, 500), null);
  assert.equal(fitStroke([0.1], 1, 500), null);
  for (const v of out!) assert.ok(v >= 0 && v <= 1);
});

test("drawing: a drawn line is simplified a lot but stays close to what was drawn", () => {
  const raw = smooth(1200);
  const out = fitStroke(raw, 1, 500)!;
  assert.ok(out.length < raw.length / 4);
  // every original point is within 0.004 of the simplified polyline
  const segs: number[][] = [];
  for (let i = 0; i + 3 < out.length; i += 2) segs.push([out[i], out[i + 1], out[i + 2], out[i + 3]]);
  for (let i = 0; i < raw.length; i += 2) {
    let best = Infinity;
    for (const [ax, ay, bx, by] of segs) {
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((raw[i] - ax) * dx + (raw[i + 1] - ay) * dy) / l2));
      best = Math.min(best, Math.hypot(raw[i] - (ax + t * dx), raw[i + 1] - (ay + t * dy)));
    }
    assert.ok(best < 0.004, `point ${i / 2} is ${best} away`);
  }
});

test("drawing: finishStroke makes a stroke, with the pen as a fraction of the slide width", () => {
  const d = emptyDeck();
  const s = finishStroke(d, [], "#EF4444", 2, wiggle(200), "1:1");
  assert.ok(s);
  assert.equal(s.color, "#ef4444");
  assert.equal(s.width, 0.02);
  assert.ok(s.points.length >= 4);
  assert.equal(finishStroke(d, [], "#EF4444", 100, line(5), "1:1")!.width, PEN_MAX_PERCENT / 100, "pen is clamped");
  assert.equal(finishStroke(d, [], "red", 2, line(5), "1:1"), null, "bad color");
  assert.equal(finishStroke(d, [], "#ef4444", 2, [], "1:1"), null);
});

test("drawing: limits on strokes and points are enforced and explained", () => {
  const d = emptyDeck();
  const many = Array.from({ length: LIMITS.strokesPerDrawing }, () => pen([0.1, 0.1]));
  assert.match(canAddStroke(d, many) ?? "", /at most 50 strokes/);
  assert.equal(canAddStroke(d, many.slice(1)), null);
  assert.equal(finishStroke(d, many, "#ef4444", 1, line(5), "1:1"), null);
  assert.equal(usedPoints(d), 0);
  assert.equal(pointsLeft(d, []), LIMITS.totalDrawingPoints);
  // other drawings in the deck use up the budget too
  const heavy: DrawElement = { id: "h", type: "draw", x: 0, y: 0, w: 1, h: 1, rotation: 0, strokes: Array.from({ length: 40 }, () => ({ color: "#000000", width: 0.02, points: line(LIMITS.pointsPerStroke - 100 > 0 ? 500 : 5) })) };
  const d2 = deckOf("1:1", heavy);
  assert.equal(usedPoints(d2), 40 * 500);
  assert.equal(pointsLeft(d2, []), LIMITS.totalDrawingPoints - 20000);
  assert.equal(pointsLeft(d2, []), 0);
  assert.match(canStartDrawing(d2, 0) ?? "", /as detailed as they can be/);
  assert.match(canAddStroke(d2, []) ?? "", /as detailed/);
  assert.equal(pointsLeft(d, [pen(line(300))]), LIMITS.totalDrawingPoints - 300);
});

test("drawing: a stroke is shortened to fit what is left of the point budget", () => {
  const d = deckOf("1:1", { id: "h", type: "draw", x: 0, y: 0, w: 1, h: 1, rotation: 0, strokes: Array.from({ length: 39 }, () => ({ color: "#000000", width: 0.02, points: line(500) })) });
  assert.equal(pointsLeft(d, []), 500);
  const s = finishStroke(d, [], "#ef4444", 1, wiggle(3000), "1:1");
  assert.ok(s && s.points.length / 2 <= 500);
  const s2 = finishStroke(d, [pen(line(499))], "#ef4444", 1, wiggle(3000), "1:1");
  assert.equal(s2, null, "one point left cannot hold a line");
  const dot = finishStroke(d, [pen(line(499))], "#ef4444", 1, [0.4, 0.4], "1:1");
  assert.ok(dot && dot.points.length === 2, "but a tap is one point");
});

test("drawing: canStartDrawing refuses a full slide and a missing slide", () => {
  assert.equal(canStartDrawing(emptyDeck(), 0), null);
  assert.ok(canStartDrawing(emptyDeck(), 4));
  const full = deckOf("1:1", ...Array.from({ length: LIMITS.elementsPerSlide }, (_, i) => ({ id: "d" + i, type: "draw" as const, x: 0, y: 0, w: 0.1, h: 0.1, rotation: 0, strokes: [{ color: "#000000", width: 0.1, points: [0.5, 0.5] }] })));
  assert.match(canStartDrawing(full, 0) ?? "", /at most 20 elements/);
});

test("drawing: buildDrawing makes a valid element that holds exactly what was drawn, in every slide shape", () => {
  for (const ratio of RATIOS) {
    const aspect = aspectOf(ratio);
    const strokes = [pen(wiggle(80), 0.02), pen(line(10, 0.9), 0.03, "#2563eb")];
    const el = buildDrawing(strokes, ratio);
    assert.ok(el, ratio);
    const deck = deckOf(ratio, el);
    assert.ok(parseDeck(deck).ok, ratio);
    // mapping the stored points back to the slide gives the drawn points
    el.strokes.forEach((st, k) => {
      for (let i = 0; i < st.points.length; i += 2) {
        assert.ok(Math.abs(el.x + st.points[i] * el.w - strokes[k].points[i]) < 2e-4, `${ratio} x`);
        assert.ok(Math.abs(el.y + st.points[i + 1] * el.h - strokes[k].points[i + 1]) < 2e-4, `${ratio} y`);
      }
      // the pen is the same width on the screen as chosen
      assert.ok(Math.abs(st.width * el.w - strokes[k].width) < 1e-4, `${ratio} pen`);
      assert.equal(st.color, strokes[k].color);
    });
    // the box is tight: the drawing plus half a pen on each side (never smaller than the minimum)
    assert.ok(el.w <= 1.1 && el.h <= 1.1 / aspect + 1, ratio);
    assert.ok(el.w >= 0.9, "the wiggle spans the width");
  }
});

test("drawing: a tap makes a small drawing that is still selectable and valid, even with the widest pen", () => {
  for (const widthPercent of [PEN_MIN_PERCENT, 1, PEN_MAX_PERCENT]) {
    for (const ratio of RATIOS) {
      const el = buildDrawing([pen([0.5, 0.5], widthPercent / 100)], ratio);
      assert.ok(el, `${widthPercent} ${ratio}`);
      assert.ok(el.w >= MIN_SIZE && el.h >= MIN_SIZE);
      assert.ok(parseDeck(deckOf(ratio, el)).ok, `${widthPercent} ${ratio}`);
      assert.ok(Math.abs(el.x + el.w / 2 - 0.5) < 1e-3 && Math.abs(el.y + el.h / 2 - 0.5) < 1e-3, "centred on the tap");
      assert.ok(Math.abs(el.strokes[0].width * el.w - widthPercent / 100) < 1e-4);
    }
  }
});

test("drawing: a drawing at the edge of the slide is valid, with the box leaning past the edge by half a pen", () => {
  for (const [x, y] of [[0, 0], [1, 1], [0, 1], [1, 0]]) {
    const el = buildDrawing([pen([x, y, x, y], 0.05)], "1:1");
    assert.ok(el);
    assert.ok(parseDeck(deckOf("1:1", el)).ok);
    assert.ok(el.x >= GEOMETRY.posMin && el.x + el.w <= GEOMETRY.posMax);
  }
});

test("drawing: a horizontal and a vertical line get a box that is not flat", () => {
  const h = buildDrawing([pen([0.1, 0.5, 0.9, 0.5], 0.01)], "1:1")!;
  const v = buildDrawing([pen([0.5, 0.1, 0.5, 0.9], 0.01)], "1:1")!;
  assert.ok(h.h >= MIN_SIZE && v.w >= MIN_SIZE);
  assert.ok(parseDeck(deckOf("1:1", h)).ok && parseDeck(deckOf("1:1", v)).ok);
});

test("drawing: buildDrawing refuses nothing, bad points, too many strokes or too many points", () => {
  assert.equal(buildDrawing([], "1:1"), null);
  assert.equal(buildDrawing([pen([0.5])], "1:1"), null);
  assert.equal(buildDrawing([pen([])], "1:1"), null);
  assert.equal(buildDrawing([pen([1.5, 0.5])], "1:1"), null);
  assert.equal(buildDrawing([pen([NaN, 0.5])], "1:1"), null);
  assert.equal(buildDrawing(Array.from({ length: LIMITS.strokesPerDrawing + 1 }, () => pen([0.5, 0.5])), "1:1"), null);
  assert.equal(buildDrawing([pen(line(LIMITS.pointsPerStroke + 1))], "1:1"), null);
  assert.ok(buildDrawing(Array.from({ length: LIMITS.strokesPerDrawing }, () => pen([0.5, 0.5])), "1:1"));
  assert.equal(buildDrawing([pen([0.5, 0.5], 0.9)], "1:1"), null, "a pen wider than the format allows relative to any box is refused, not stored");
});

test("drawing: a built drawing is added on top and survives every slide shape change", () => {
  const el = buildDrawing([pen(wiggle(60), 0.02)], "1:1")!;
  const d = addElement(emptyDeck(), 0, el);
  assert.ok(d && parseDeck(d).ok);
  for (const to of RATIOS) {
    const mapped = elementToRatio(el, "1:1", to);
    assert.equal(mapped.type, "draw");
    assert.ok(parseDeck(deckOf(to, mapped as DrawElement)).ok, to);
  }
});

test("drawing: setDrawColor recolors every stroke, lowercased, without touching the input", () => {
  const el = { ...buildDrawing([pen(line(4), 0.01), pen(line(4, 0.2), 0.01, "#2563eb")], "1:1")!, id: "d" };
  const d = deckOf("1:1", el);
  const before = JSON.stringify(d);
  assert.equal(drawColor(el), null, "two colors");
  const out = setDrawColor(d, 0, "d", "#22C55E");
  assert.ok(out);
  assert.equal(JSON.stringify(d), before);
  const e2 = out.slides[0].elements[0] as DrawElement;
  assert.deepEqual(e2.strokes.map((s) => s.color), ["#22c55e", "#22c55e"]);
  assert.equal(drawColor(e2), "#22c55e");
  assert.deepEqual(e2.strokes.map((s) => s.points), el.strokes.map((s) => s.points), "points unchanged");
  assert.equal(setDrawColor(out, 0, "d", "#22c55e"), null, "already that color");
  assert.equal(setDrawColor(d, 0, "d", "green"), null);
  assert.equal(setDrawColor(d, 0, "nope", "#22c55e"), null);
  assert.equal(setDrawColor(d, 3, "d", "#22c55e"), null);
  const other = deckOf("1:1");
  other.slides[0].elements = [{ id: "e", type: "emoji", emoji: "🎉", x: 0.4, y: 0.4, w: 0.2, h: 0.2, rotation: 0 }];
  assert.equal(setDrawColor(other, 0, "e", "#22c55e"), null, "only drawings");
  assert.equal(drawColor({ ...el, strokes: [] }), null);
  assert.ok(DEFAULT_PEN_COLOR);
});

test("drawing: a stroke with an odd number of coordinates cannot be stored", () => {
  assert.equal(fitStroke([0.1, 0.2, 0.3], 1, 500), null);
  assert.equal(fitStroke([0.1, 0.2, 0.3, 0.4, 0.5], 1, 500), null);
});

test("drawing: finishStroke never keeps more points than one stroke may have, even with plenty of budget left", () => {
  const s = finishStroke(emptyDeck(), [], "#ef4444", 1, wiggle(6000), "1:1");
  assert.ok(s);
  assert.ok(s.points.length / 2 <= LIMITS.pointsPerStroke, String(s.points.length / 2));
});

test("drawing: the box is exactly the drawn area plus one pen (half on each side), in slide pixels", () => {
  for (const ratio of RATIOS) {
    const aspect = aspectOf(ratio);
    const el = buildDrawing([pen([0.2, 0.3, 0.7, 0.8], 0.04)], ratio)!;
    assert.ok(Math.abs(el.w - (0.5 + 0.04)) < 1e-4, `${ratio} w ${el.w}`);
    assert.ok(Math.abs(el.h - (0.5 + 0.04 * aspect)) < 1e-4, `${ratio} h ${el.h}`);
    assert.ok(Math.abs(el.x - (0.2 - 0.02)) < 1e-4 && Math.abs(el.y - (0.3 - 0.02 * aspect)) < 1e-4, ratio);
  }
});

test("drawing: a box or pen the saved format could not hold is refused rather than stored", () => {
  assert.equal(buildDrawing([pen([0, 0], 0.25)], "1:1"), null, "box would reach past the allowed left edge");
  assert.equal(buildDrawing([pen([1, 1], 0.45)], "1:1"), null, "box would be wider than the format allows");
  assert.equal(buildDrawing([pen([0.1, 0.5, 0.9, 0.5], 0.001)], "1:1"), null, "pen too thin relative to the drawing");
});

test("drawing: every drawing gets its own id", () => {
  const a = buildDrawing([pen([0.5, 0.5])], "1:1")!;
  const b = buildDrawing([pen([0.5, 0.5])], "1:1")!;
  assert.notEqual(a.id, b.id);
});
