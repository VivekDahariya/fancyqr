import test from "node:test";
import assert from "node:assert/strict";
import { CELLS, EXIT_MS, INTRO_MS, MIN_SHOW_MS, SIDE, drawingCells, easeOutBack, exitProgress, holdRemaining, introProgress } from "./reveal.ts";

const middle = (SIDE / 2) * SIDE + SIDE / 2;
const corner = 0;

test("reveal: every cell is fully in by the end of the intro, and nothing has started at time 0 except possibly the middle", () => {
  for (let i = 0; i < CELLS; i++) {
    assert.equal(introProgress(i, INTRO_MS), 1, `cell ${i}`);
    assert.equal(introProgress(i, 0), 0, `cell ${i} at 0`);
    assert.equal(introProgress(i, -50), 0);
  }
});

test("reveal: cells near the middle bloom before cells near the corners, and progress never goes backwards", () => {
  assert.ok(introProgress(middle, 200) > introProgress(corner, 200));
  assert.ok(introProgress(middle, 200) > 0);
  assert.equal(introProgress(corner, 200), 0);
  for (const i of [0, 100, middle, 4095]) {
    let prev = 0;
    for (let t = 0; t <= INTRO_MS + 100; t += 25) {
      const p = introProgress(i, t);
      assert.ok(p >= prev && p >= 0 && p <= 1);
      prev = p;
    }
  }
});

test("reveal: the dissolve starts with everything there, ends with everything gone, and moves outward from the middle", () => {
  for (let i = 0; i < CELLS; i++) {
    assert.equal(exitProgress(i, 0), 0, `cell ${i}`);
    assert.equal(exitProgress(i, EXIT_MS), 1, `cell ${i} end`);
  }
  assert.ok(exitProgress(middle, 150) > exitProgress(corner, 150));
});

test("reveal: the size curve starts at 0, ends at 1 and overshoots a little in between", () => {
  assert.ok(Math.abs(easeOutBack(0)) < 1e-9);
  assert.equal(easeOutBack(1), 1);
  assert.ok(Math.max(...Array.from({ length: 101 }, (_, i) => easeOutBack(i / 100))) > 1);
  assert.ok(Math.abs(easeOutBack(-1)) < 1e-9);
  assert.equal(easeOutBack(5), 1);
});

test("reveal: only a valid drawing string gives cells", () => {
  const good = "01234567".repeat(512);
  const cells = drawingCells(good);
  assert.ok(cells && cells.length === CELLS && cells[0] === 0 && cells[7] === 7 && cells[4095] === 7);
  for (const bad of [null, undefined, 5, "", "0".repeat(4095), "0".repeat(4097), "8".repeat(4096), "a".repeat(4096), `${"0".repeat(4095)} `]) {
    assert.equal(drawingCells(bad), null);
  }
});

test("reveal: the drawing is held on screen for a minimum time, and no longer than needed", () => {
  assert.equal(holdRemaining(0), MIN_SHOW_MS);
  assert.equal(holdRemaining(MIN_SHOW_MS - 1), 1);
  assert.equal(holdRemaining(MIN_SHOW_MS), 0);
  assert.equal(holdRemaining(MIN_SHOW_MS + 5000), 0);
  assert.ok(MIN_SHOW_MS > INTRO_MS, "the bloom finishes before the dissolve may start");
});
