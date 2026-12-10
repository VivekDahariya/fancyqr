import { test } from "node:test";
import assert from "node:assert/strict";
import { GEOMETRY } from "./config.ts";
import { HANDLES, MIN_SIZE, boxOf, moveBox, normaliseRotation, resizeBox, rotateBox, setBox, transformBox, type Box, type Handle, type Stage } from "./geometry.ts";
import { newTextElement } from "./elements.ts";
import { emptyDeck, parseDeck } from "./validate.ts";
import type { Deck, DeckElement } from "./types.ts";

const SQUARE: Stage = { width: 400, height: 400 };
const WIDE: Stage = { width: 640, height: 360 };
const close = (a: number, b: number, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const base: Box = { x: 0.3, y: 0.4, w: 0.2, h: 0.1, rotation: 0 };

/** Where the corners of a box are on the screen, in pixels. */
function corners(b: Box, s: Stage): { x: number; y: number }[] {
  const cx = (b.x + b.w / 2) * s.width;
  const cy = (b.y + b.h / 2) * s.height;
  const t = (b.rotation * Math.PI) / 180;
  const hw = (b.w * s.width) / 2;
  const hh = (b.h * s.height) / 2;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: cx + x * Math.cos(t) - y * Math.sin(t), y: cy + x * Math.sin(t) + y * Math.cos(t) }));
}
/** A point on the box in its own frame (-1..1 on each axis), on the screen. */
function pointOf(b: Box, s: Stage, ux: number, uy: number): { x: number; y: number } {
  const cx = (b.x + b.w / 2) * s.width;
  const cy = (b.y + b.h / 2) * s.height;
  const t = (b.rotation * Math.PI) / 180;
  const x = (ux * b.w * s.width) / 2;
  const y = (uy * b.h * s.height) / 2;
  return { x: cx + x * Math.cos(t) - y * Math.sin(t), y: cy + x * Math.sin(t) + y * Math.cos(t) };
}

test("geometry: moving shifts the box by exactly the pointer movement, in any stage shape", () => {
  for (const s of [SQUARE, WIDE]) {
    const m = moveBox(base, 40, -20, s);
    close(m.x - base.x, 40 / s.width, 1e-4);
    close(m.y - base.y, -20 / s.height, 1e-4);
    assert.equal(m.w, base.w);
    assert.equal(m.h, base.h);
    assert.equal(m.rotation, 0);
  }
});

test("geometry: moving by nothing gives the same box", () => {
  assert.deepEqual(moveBox(base, 0, 0, SQUARE), base);
});

test("geometry: the centre cannot be dragged out of the stage", () => {
  const far = moveBox(base, 5000, 5000, SQUARE);
  close(far.x + far.w / 2, 1, 1e-4);
  close(far.y + far.h / 2, 1, 1e-4);
  const away = moveBox(base, -5000, -5000, SQUARE);
  close(away.x + away.w / 2, 0, 1e-4);
  close(away.y + away.h / 2, 0, 1e-4);
});

test("geometry: a moved box is valid for the validator", () => {
  const d = emptyDeck();
  const el: DeckElement = { ...newTextElement("1:1"), ...moveBox(boxOf(newTextElement("1:1")), 9999, -9999, SQUARE) };
  d.slides[0].elements = [el];
  assert.ok(parseDeck(d).ok);
});

test("geometry: dragging the east handle widens to the right and keeps the left edge", () => {
  const r = resizeBox(base, "e", 50, 0, SQUARE);
  close(r.x, base.x, 1e-4);
  close(r.w, base.w + 50 / SQUARE.width, 1e-4);
  assert.equal(r.h, base.h);
  assert.equal(r.y, base.y);
});

test("geometry: dragging the west handle keeps the right edge", () => {
  const r = resizeBox(base, "w", -30, 0, SQUARE);
  close(r.x + r.w, base.x + base.w, 1e-4);
  close(r.w, base.w + 30 / SQUARE.width, 1e-4);
});

test("geometry: north and south handles change only the height and keep the opposite edge", () => {
  const n = resizeBox(base, "n", 0, -40, WIDE);
  close(n.y + n.h, base.y + base.h, 1e-4);
  close(n.h, base.h + 40 / WIDE.height, 1e-4);
  assert.equal(n.w, base.w);
  const s = resizeBox(base, "s", 0, 25, WIDE);
  close(s.y, base.y, 1e-4);
  close(s.h, base.h + 25 / WIDE.height, 1e-4);
});

test("geometry: a corner handle keeps the opposite corner where it is (not rotated)", () => {
  for (const [h, ox, oy] of [["se", -1, -1], ["nw", 1, 1], ["ne", -1, 1], ["sw", 1, -1]] as const) {
    const before = pointOf(base, SQUARE, ox, oy);
    const r = resizeBox(base, h, 17, 23, SQUARE);
    const after = pointOf(r, SQUARE, ox, oy);
    close(after.x, before.x, 0.01);
    close(after.y, before.y, 0.01);
  }
});

test("geometry: for every handle and rotation the opposite side stays put on the screen", () => {
  const opposite: Record<Handle, [number, number]> = { n: [0, 1], ne: [-1, 1], e: [-1, 0], se: [-1, -1], s: [0, -1], sw: [1, -1], w: [1, 0], nw: [1, 1] };
  for (const rotation of [0, 30, 90, -45, 135, 180]) {
    for (const stage of [SQUARE, WIDE]) {
      for (const handle of HANDLES) {
        const start: Box = { ...base, rotation };
        const [ox, oy] = opposite[handle];
        const before = pointOf(start, stage, ox, oy);
        const r = resizeBox(start, handle, 21, -13, stage);
        const after = pointOf(r, stage, ox, oy);
        close(after.x, before.x, 0.02);
        close(after.y, before.y, 0.02);
        assert.equal(r.rotation, normaliseRotation(rotation));
      }
    }
  }
});

test("geometry: on a rotated element the east handle grows it along its own axis", () => {
  const start: Box = { ...base, rotation: 90 };
  // Turned a quarter turn, the element's east side faces down the screen, so dragging down widens it.
  const r = resizeBox(start, "e", 0, 40, SQUARE);
  close(r.w, base.w + 40 / SQUARE.width, 1e-4);
  const sideways = resizeBox(start, "e", 40, 0, SQUARE);
  close(sideways.w, base.w, 1e-4);
});

test("geometry: it cannot be made smaller than the minimum, and the far edge still stays put", () => {
  const r = resizeBox(base, "e", -9999, 0, SQUARE);
  close(r.w, MIN_SIZE, 1e-4);
  close(r.x, base.x, 1e-4);
  const t = resizeBox(base, "s", 0, -9999, WIDE);
  close(t.h * WIDE.height, MIN_SIZE * WIDE.width, 0.01);
  close(t.y, base.y, 1e-4);
});

test("geometry: it cannot be made larger than the stage allows", () => {
  const r = resizeBox({ ...base, x: 0.5, y: 0.5 }, "se", 99999, 99999, SQUARE);
  assert.ok(r.w <= GEOMETRY.sizeMax && r.h <= GEOMETRY.sizeMax);
  const d = emptyDeck();
  d.slides[0].elements = [{ ...newTextElement("1:1"), ...r }];
  assert.ok(parseDeck(d).ok);
});

test("geometry: rotating follows the pointer around the centre", () => {
  const cx = (base.x + base.w / 2) * SQUARE.width;
  const cy = (base.y + base.h / 2) * SQUARE.height;
  // Handle straight above the centre, pointer moved to straight to the right: a quarter turn clockwise.
  const r = rotateBox(base, { x: cx, y: cy - 100 }, { x: cx + 100, y: cy }, SQUARE);
  assert.equal(r.rotation, 90);
  const l = rotateBox(base, { x: cx, y: cy - 100 }, { x: cx - 100, y: cy }, SQUARE);
  assert.equal(l.rotation, -90);
  assert.equal(r.x, base.x);
  assert.equal(r.w, base.w);
});

test("geometry: rotating adds to the rotation the element already had", () => {
  const start: Box = { ...base, rotation: 20 };
  const cx = (start.x + start.w / 2) * SQUARE.width;
  const cy = (start.y + start.h / 2) * SQUARE.height;
  const t = (50 * Math.PI) / 180;
  const r = rotateBox(start, { x: cx + 100, y: cy }, { x: cx + 100 * Math.cos(t), y: cy + 100 * Math.sin(t) }, SQUARE);
  close(r.rotation, 70, 0.1);
});

test("geometry: rotation snaps near multiples of 45 and to 15 with Shift", () => {
  const cx = (base.x + base.w / 2) * SQUARE.width;
  const cy = (base.y + base.h / 2) * SQUARE.height;
  const at = (deg: number) => ({ x: cx + 100 * Math.cos((deg * Math.PI) / 180), y: cy + 100 * Math.sin((deg * Math.PI) / 180) });
  assert.equal(rotateBox(base, at(0), at(88), SQUARE).rotation, 90);
  assert.equal(rotateBox(base, at(0), at(42.5), SQUARE).rotation, 45);
  close(rotateBox(base, at(0), at(80), SQUARE).rotation, 80, 0.1);
  assert.equal(rotateBox(base, at(0), at(80), SQUARE, true).rotation, 75);
  assert.equal(rotateBox(base, at(0), at(7), SQUARE, true).rotation, 0);
});

test("geometry: rotation is kept in (-180, 180]", () => {
  assert.equal(normaliseRotation(190), -170);
  assert.equal(normaliseRotation(-190), 170);
  assert.equal(normaliseRotation(180), 180);
  assert.equal(normaliseRotation(-180), 180);
  assert.equal(normaliseRotation(360), 0);
  assert.equal(normaliseRotation(725), 5);
  assert.equal(normaliseRotation(-0.04), 0);
  assert.ok(Object.is(normaliseRotation(-0.04), 0));
});

test("geometry: the step buttons move, turn and scale by one small step", () => {
  const m = transformBox(base, "right", SQUARE);
  close(m.x - base.x, 0.01, 1e-4);
  close(transformBox(base, "left", SQUARE).x - base.x, -0.01, 1e-4);
  close(transformBox(base, "down", WIDE).y - base.y, 0.01, 1e-4);
  close(transformBox(base, "up", WIDE).y - base.y, -0.01, 1e-4);
  assert.equal(transformBox(base, "rotate-right", SQUARE).rotation, 15);
  assert.equal(transformBox(base, "rotate-left", SQUARE).rotation, -15);
  assert.equal(transformBox({ ...base, rotation: 170 }, "rotate-right", SQUARE).rotation, -175);
  const big = transformBox(base, "larger", SQUARE);
  close(big.w / base.w, 1.1, 1e-3);
  close(big.h / base.h, 1.1, 1e-3);
  close(big.x + big.w / 2, base.x + base.w / 2, 1e-4);
  close(big.y + big.h / 2, base.y + base.h / 2, 1e-4);
  const small = transformBox(base, "smaller", SQUARE);
  close(small.w / base.w, 1 / 1.1, 1e-3);
});

test("geometry: the smaller button stops at the minimum size instead of vanishing", () => {
  let b: Box = base;
  for (let i = 0; i < 80; i++) b = transformBox(b, "smaller", SQUARE);
  assert.ok(b.w >= MIN_SIZE - 1e-4 && b.h >= MIN_SIZE - 1e-4 || Math.min(b.w * SQUARE.width, b.h * SQUARE.height) >= MIN_SIZE * SQUARE.width - 0.1, JSON.stringify(b));
  assert.ok(b.w > 0 && b.h > 0);
});

test("geometry: the larger button stops at the maximum", () => {
  let b: Box = base;
  for (let i = 0; i < 200; i++) b = transformBox(b, "larger", SQUARE);
  assert.ok(b.w <= GEOMETRY.sizeMax && b.h <= GEOMETRY.sizeMax);
});

function deckOf(...els: DeckElement[]): Deck {
  const d = emptyDeck();
  d.slides[0].elements = els;
  return d;
}

test("geometry: setBox changes only that element's box and leaves the input alone", () => {
  const a = { ...newTextElement("1:1"), id: "a" };
  const b = { ...newTextElement("1:1"), id: "b" };
  const d = deckOf(a, b);
  const before = JSON.stringify(d);
  const out = setBox(d, 0, "b", { x: 0.2, y: 0.3, w: 0.4, h: 0.1, rotation: 30 });
  assert.ok(out);
  assert.equal(JSON.stringify(d), before);
  assert.deepEqual(out.slides[0].elements[0], a);
  assert.deepEqual(boxOf(out.slides[0].elements[1]), { x: 0.2, y: 0.3, w: 0.4, h: 0.1, rotation: 30 });
  assert.equal((out.slides[0].elements[1] as typeof b).text, b.text);
  assert.ok(parseDeck(out).ok);
});

test("geometry: setBox refuses a missing element, bad numbers and a change that changes nothing", () => {
  const a = { ...newTextElement("1:1"), id: "a" };
  const d = deckOf(a);
  const ok = { x: 0.2, y: 0.3, w: 0.4, h: 0.1, rotation: 0 };
  assert.equal(setBox(d, 0, "zzz", ok), null);
  assert.equal(setBox(d, 4, "a", ok), null);
  assert.equal(setBox(d, 0, "a", boxOf(a)), null);
  for (const bad of [{ x: NaN }, { y: Infinity }, { w: 0 }, { h: -1 }, { w: GEOMETRY.sizeMax + 0.1 }, { x: GEOMETRY.posMax + 0.1 }, { y: GEOMETRY.posMin - 0.1 }, { rotation: 361 }, { rotation: -361 }]) {
    assert.equal(setBox(d, 0, "a", { ...ok, ...bad }), null, JSON.stringify(bad));
  }
  assert.equal(setBox(d, 0, "a", { ...ok, x: "0.2" as unknown as number }), null);
});

test("geometry: a long random drag sequence always gives a valid deck", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let b: Box = boxOf(newTextElement("16:9"));
  for (let i = 0; i < 400; i++) {
    const stage = i % 2 ? SQUARE : WIDE;
    const k = Math.floor(rnd() * 3);
    const dx = (rnd() - 0.5) * 900;
    const dy = (rnd() - 0.5) * 900;
    b = k === 0 ? moveBox(b, dx, dy, stage) : k === 1 ? resizeBox(b, HANDLES[Math.floor(rnd() * 8)], dx, dy, stage) : rotateBox(b, { x: 100, y: 100 }, { x: 100 + dx, y: 100 + dy }, stage, rnd() < 0.3);
    const d = emptyDeck();
    d.slides[0].elements = [{ ...newTextElement("1:1"), ...b }];
    assert.ok(parseDeck(d).ok, `step ${i}: ${JSON.stringify(b)}`);
    assert.ok(b.x + b.w / 2 >= -1e-4 && b.x + b.w / 2 <= 1 + 1e-4 || k === 2);
  }
  assert.ok(corners(b, SQUARE).every((c) => Number.isFinite(c.x)));
});

test("geometry: a turned element's own down direction is respected when resizing", () => {
  const start: Box = { ...base, rotation: 90 };
  // A quarter turn: the element's south side faces left on the screen, so dragging left makes it taller.
  const taller = resizeBox(start, "s", -40, 0, SQUARE);
  close(taller.h * SQUARE.height, base.h * SQUARE.height + 40, 0.01);
  const shorter = resizeBox(start, "s", 15, 0, SQUARE);
  close(shorter.h * SQUARE.height, base.h * SQUARE.height - 15, 0.01);
});

test("geometry: at the largest size the side opposite the handle still stays put", () => {
  const wideStart: Box = { x: -0.4, y: 0.4, w: 0.9, h: 0.1, rotation: 0 };
  const e = resizeBox(wideStart, "e", 99999, 0, SQUARE);
  close(e.w, GEOMETRY.sizeMax, 1e-4);
  close(e.x, wideStart.x, 1e-4);
  const tallStart: Box = { x: 0.4, y: -0.1, w: 0.2, h: 0.3, rotation: 0 };
  const s = resizeBox(tallStart, "s", 0, 99999, WIDE);
  close(s.h, GEOMETRY.sizeMax, 1e-4);
  close(s.y, tallStart.y, 1e-4);
});
