import test from "node:test";
import assert from "node:assert/strict";
import { bytesToToken } from "./token.ts";
import { buildGrid } from "./encode.ts";
import { gridToRgba } from "./raster.ts";
import { MAX_FRAME_SIDE, readFrameRequest } from "./frame-message.ts";
import { renderScene, rngFrom } from "./scene-helpers.ts";

const r = rngFrom(21);
const DRAWING = new Uint8Array(4096).map(() => Math.floor(r() * 8));
const KEY = new Uint8Array(16).map(() => Math.floor(r() * 256));
const grid = buildGrid(DRAWING, KEY);
if (!grid.ok) throw new Error(grid.error);
const QR = gridToRgba(grid.value, 10, 2);

function frame(extra: object = {}) {
  return renderScene(QR, {
    width: 800,
    height: 450,
    size: 380,
    rotate: 12,
    tiltX: 12,
    tiltY: -8,
    background: "texture",
    blur: 1,
    noise: 5,
    gain: 1,
    offset: 0,
    cast: [1, 1, 1],
    seed: 4,
    ...extra,
  });
}

test("frame message: a camera frame with a code gives its token, drawing and four corners", () => {
  const img = frame();
  const buffer = (img.data as Uint8ClampedArray).buffer.slice(0) as ArrayBuffer;
  const res = readFrameRequest({ id: 7, width: img.width, height: img.height, buffer });
  assert.equal(res.id, 7);
  assert.equal(res.found, true);
  if (!res.found) return;
  assert.equal(res.token, bytesToToken(KEY));
  assert.equal(res.drawing, Array.from(DRAWING).join(""));
  assert.equal(res.corners.length, 4);
  for (const c of res.corners) assert.ok(c.x >= 0 && c.x <= img.width && c.y >= 0 && c.y <= img.height);
});

test("frame message: a frame without a code gives found: false", () => {
  const blank = new Uint8ClampedArray(640 * 360 * 4).fill(200);
  assert.deepEqual(readFrameRequest({ id: 3, width: 640, height: 360, buffer: blank.buffer }), { id: 3, found: false });
});

test("frame message: wrong sizes and wrong types are refused without throwing", () => {
  const ok = new Uint8ClampedArray(10 * 10 * 4).buffer;
  const bad: unknown[] = [
    null,
    undefined,
    "text",
    {},
    { id: 1, width: 10, height: 10, buffer: new ArrayBuffer(12) },
    { id: 1, width: 10.5, height: 10, buffer: ok },
    { id: 1, width: -10, height: -10, buffer: ok },
    { id: 1, width: 0, height: 10, buffer: new ArrayBuffer(0) },
    { id: 1, width: MAX_FRAME_SIDE + 1, height: 1, buffer: new ArrayBuffer((MAX_FRAME_SIDE + 1) * 4) },
    { id: 1, width: 10, height: 10, buffer: new Uint8Array(400) },
    { id: 1, width: "10", height: "10", buffer: ok },
  ];
  for (const m of bad) {
    const res = readFrameRequest(m);
    assert.equal(res.found, false);
  }
  assert.equal(readFrameRequest({ id: 9, width: 10, height: 10, buffer: new ArrayBuffer(12) }).id, 9);
  assert.equal(readFrameRequest(null).id, -1);
});
