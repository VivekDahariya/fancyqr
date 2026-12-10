import { test } from "node:test";
import assert from "node:assert/strict";
import { RATIOS, SHAPE_KINDS, FONT_IDS, LINE_SHAPES } from "./config.ts";
import { shapeParts } from "./shapes.ts";
import { FONT_STACKS, SWIPE_MIN_PX, aspectOf, decideGesture, emojiSizeCqw, slideBackgroundCss, stepIndex } from "./stage.ts";

test("stage: aspect ratios", () => {
  assert.equal(aspectOf("1:1"), 1);
  assert.equal(aspectOf("16:9"), 16 / 9);
  assert.equal(aspectOf("9:16"), 9 / 16);
  for (const r of RATIOS) assert.ok(aspectOf(r) > 0);
});

test("stage: an emoji fills the shorter side of its box, a bit smaller", () => {
  // square stage, square box 20% x 20% -> 20 units wide, 20 high -> 17
  assert.equal(emojiSizeCqw(0.2, 0.2, "1:1"), 17);
  // wide box: height is the limit
  assert.equal(emojiSizeCqw(0.5, 0.1, "1:1"), 8.5);
  // tall stage 9:16: a box 0.2 x 0.2 is 20 wide but 0.2*100/(9/16) = 35.556 tall -> width limits
  assert.equal(emojiSizeCqw(0.2, 0.2, "9:16"), 17);
  // wide stage 16:9: the same box is only 11.25 tall in width units -> height limits
  assert.equal(emojiSizeCqw(0.2, 0.2, "16:9"), 9.563);
});

test("stage: every font id has a stack that ends in a generic family", () => {
  for (const id of FONT_IDS) assert.match(FONT_STACKS[id], /(sans-serif|serif|cursive)$/, id);
  assert.deepEqual(Object.keys(FONT_STACKS).sort(), [...FONT_IDS].sort());
});

test("stage: backgrounds become CSS", () => {
  assert.equal(slideBackgroundCss({ kind: "solid", color: "#ffffff" }), "#ffffff");
  assert.equal(slideBackgroundCss({ kind: "gradient", from: "#ff0000", to: "#0000ff", angle: 45 }), "linear-gradient(45deg, #ff0000, #0000ff)");
});

test("stage: slide stepping stops at both ends and never wraps", () => {
  assert.equal(stepIndex(0, "next", 5), 1);
  assert.equal(stepIndex(4, "next", 5), 4);
  assert.equal(stepIndex(0, "prev", 5), 0);
  assert.equal(stepIndex(3, "prev", 5), 2);
  assert.equal(stepIndex(0, "next", 1), 0);
  assert.equal(stepIndex(0, "prev", 1), 0);
});

test("gesture: a swipe left is next and a swipe right is previous", () => {
  assert.equal(decideGesture({ dx: -80, dy: 5, elapsedMs: 200, startFraction: 0.5 }), "next");
  assert.equal(decideGesture({ dx: 80, dy: -5, elapsedMs: 200, startFraction: 0.5 }), "prev");
  assert.equal(decideGesture({ dx: -SWIPE_MIN_PX, dy: 0, elapsedMs: 900, startFraction: 0.9 }), "next", "a slow swipe still counts");
  assert.equal(decideGesture({ dx: SWIPE_MIN_PX, dy: 0, elapsedMs: 900, startFraction: 0.1 }), "prev");
});

test("gesture: a mostly vertical drag or a short drag is nothing", () => {
  assert.equal(decideGesture({ dx: 60, dy: 60, elapsedMs: 200, startFraction: 0.5 }), null);
  assert.equal(decideGesture({ dx: 45, dy: 40, elapsedMs: 200, startFraction: 0.5 }), null);
  assert.equal(decideGesture({ dx: 25, dy: 0, elapsedMs: 200, startFraction: 0.5 }), null);
  assert.equal(decideGesture({ dx: 0, dy: 90, elapsedMs: 200, startFraction: 0.5 }), null);
});

test("gesture: a quick tap goes back in the left third and forward everywhere else", () => {
  assert.equal(decideGesture({ dx: 0, dy: 0, elapsedMs: 80, startFraction: 0.1 }), "prev");
  assert.equal(decideGesture({ dx: 2, dy: 3, elapsedMs: 80, startFraction: 0.32 }), "prev");
  assert.equal(decideGesture({ dx: 0, dy: 0, elapsedMs: 80, startFraction: 0.34 }), "next");
  assert.equal(decideGesture({ dx: 0, dy: 0, elapsedMs: 80, startFraction: 0.9 }), "next");
});

test("gesture: a long press, or a press that wandered, is not a tap", () => {
  assert.equal(decideGesture({ dx: 0, dy: 0, elapsedMs: 800, startFraction: 0.9 }), null);
  assert.equal(decideGesture({ dx: 12, dy: 0, elapsedMs: 80, startFraction: 0.9 }), null);
  assert.equal(decideGesture({ dx: 0, dy: -12, elapsedMs: 80, startFraction: 0.9 }), null);
});

test("gesture: garbage numbers never navigate", () => {
  for (const bad of [Number.NaN, Infinity, -Infinity]) {
    assert.equal(decideGesture({ dx: bad, dy: 0, elapsedMs: 10, startFraction: 0.5 }), null);
    assert.equal(decideGesture({ dx: 0, dy: 0, elapsedMs: bad, startFraction: 0.5 }), null);
    assert.equal(decideGesture({ dx: 0, dy: 0, elapsedMs: 10, startFraction: bad }), null);
  }
});

test("shapes: every shape kind has drawable parts inside the 0..100 box", () => {
  const nums = (s: string) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  for (const kind of SHAPE_KINDS) {
    const parts = shapeParts(kind);
    assert.ok(parts.length >= 1, kind);
    for (const p of parts) {
      const values = p.tag === "rect" ? [p.x, p.y, p.x + p.width, p.y + p.height] : p.tag === "ellipse" ? [p.cx - p.rx, p.cy - p.ry, p.cx + p.rx, p.cy + p.ry] : nums(p.tag === "polygon" ? p.points : p.d);
      for (const v of values) assert.ok(v >= 0 && v <= 100, `${kind}: ${v}`);
    }
  }
  assert.equal(shapeParts("star").length, 1);
  const star = shapeParts("star")[0];
  assert.equal(star.tag === "polygon" && star.points.split(" ").length, 10, "a five-pointed star has 10 corners");
  for (const kind of LINE_SHAPES) assert.ok(shapeParts(kind).every((p) => p.tag === "path"), `${kind} is a stroke-only path`);
});
