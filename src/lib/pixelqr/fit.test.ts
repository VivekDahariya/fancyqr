import test from "node:test";
import assert from "node:assert/strict";
import { fitWithin } from "./fit.ts";

test("fit: a picture that is small enough keeps its size", () => {
  assert.deepEqual(fitWithin(1216, 1216, 16_000_000), { width: 1216, height: 1216 });
  assert.deepEqual(fitWithin(4000, 4000, 16_000_000), { width: 4000, height: 4000 }); // exactly at the limit
});

test("fit: a bigger picture is shrunk to at most maxPixels and keeps its shape", () => {
  for (const [w, h] of [[8000, 6000], [12000, 9000], [9000, 12000], [40000, 500], [500, 40000], [4001, 4001]]) {
    const out = fitWithin(w, h, 16_000_000);
    assert.ok(out.width * out.height <= 16_000_000, `${w}x${h} -> ${out.width}x${out.height}`);
    assert.ok(out.width >= 1 && out.height >= 1);
    const ratioIn = w / h;
    const ratioOut = out.width / out.height;
    assert.ok(Math.abs(ratioOut - ratioIn) / ratioIn < 0.01 || Math.min(out.width, out.height) <= 2, `${w}x${h} ratio`);
    assert.ok(out.width * out.height > 0.97 * 16_000_000 || out.width === 1 || out.height === 1, `${w}x${h} not shrunk too far`);
  }
});

test("fit: invalid sizes are rejected", () => {
  for (const bad of [[0, 10], [10, 0], [-1, 10], [1.5, 10], [Number.NaN, 10], [10, Infinity]] as const) {
    assert.throws(() => fitWithin(bad[0], bad[1], 100), RangeError);
  }
  assert.throws(() => fitWithin(10, 10, 0), RangeError);
  assert.throws(() => fitWithin(10, 10, Number.NaN), RangeError);
});
