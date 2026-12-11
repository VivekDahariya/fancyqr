import test from "node:test";
import assert from "node:assert/strict";
import { partsFromPhoto, qrImageFromParts } from "./codec.ts";
import { decodeImage, type ImageLike } from "./decode.ts";
import { buildGrid } from "./encode.ts";
import { locateAndDecode } from "./locate.ts";
import { gridToRgba, type Rgba } from "./raster.ts";
import { bytesToToken } from "./token.ts";
import { paintRect, paintRing, renderScene, rngFrom, type Background, type SceneOptions } from "./scene-helpers.ts";

// A fixed code to put into synthetic camera frames.
const rnd = rngFrom(7);
const DRAWING = new Uint8Array(4096).map(() => Math.floor(rnd() * 8));
const KEY = new Uint8Array(16).map(() => Math.floor(rnd() * 256));
const grid = buildGrid(DRAWING, KEY);
if (!grid.ok) throw new Error(grid.error);
const QR: Rgba = gridToRgba(grid.value, 10, 2);
const BACKGROUNDS: Background[] = ["light", "dark", "texture", "bezel"];

function scene(i: number, extra: Partial<SceneOptions> = {}) {
  return renderScene(QR, {
    width: 1000,
    height: 600,
    size: 400,
    rotate: 0,
    tiltX: 0,
    tiltY: 0,
    background: BACKGROUNDS[i % 4],
    blur: 1,
    noise: 6,
    gain: 1,
    offset: 0,
    cast: [1, 1, 1],
    seed: i + 1,
    ...extra,
  });
}

function assertSameCode(img: ImageLike, label: string) {
  const r = locateAndDecode(img);
  assert.equal(r.ok, true, `${label}: not found (${r.ok ? "" : r.error})`);
  if (!r.ok) return;
  assert.deepEqual(Array.from(r.value.key), Array.from(KEY), `${label}: wrong key`);
  assert.deepEqual(Array.from(r.value.drawing), Array.from(DRAWING), `${label}: wrong drawing`);
}

test("locate: a code lying straight on any background is found and read exactly", () => {
  for (let i = 0; i < 4; i++) assertSameCode(scene(i), `background ${BACKGROUNDS[i]}`);
});

test("locate: found at any rotation, even upside down", () => {
  const turns = [0, 20, 45, 70, 90, 135, 180, 225, 270, 330];
  turns.forEach((deg, i) => assertSameCode(scene(i, { rotate: deg, size: 380 }), `rotated ${deg}`));
});

test("locate: found when the camera looks at the code from an angle (up to about 35 degrees)", () => {
  const tilts: [number, number][] = [
    [15, 0],
    [0, 15],
    [30, 10],
    [-30, 15],
    [20, -35],
    [-35, -20],
  ];
  tilts.forEach(([tx, ty], i) => assertSameCode(scene(i, { tiltX: tx, tiltY: ty, rotate: i * 61, size: 420 }), `tilt ${tx}/${ty}`));
});

test("locate: dim light, a color cast, blur and noise do not stop it", () => {
  assertSameCode(scene(0, { gain: 0.45, offset: 5, cast: [1, 0.9, 0.75], rotate: 25 }), "dim and yellowish");
  assertSameCode(scene(1, { blur: 2, noise: 12, rotate: 200, size: 440 }), "blurry and noisy");
  assertSameCode(scene(2, { gain: 1.15, offset: 20, cast: [0.8, 1, 1], tiltX: 20, rotate: 300 }), "bright and bluish");
});

test("locate: off-center codes and big camera pictures (shrunk first) are found", () => {
  assertSameCode(scene(0, { cx: 0.3, cy: 0.5, rotate: 10 }), "left of center");
  assertSameCode(scene(1, { cx: 0.72, cy: 0.5, rotate: 100 }), "right of center");
  assertSameCode(renderScene(QR, { ...baseOptions(), width: 2400, height: 1800, size: 1100, rotate: 31, tiltX: 20 }), "2400x1800 photo");
});

function baseOptions(): SceneOptions {
  return {
    width: 1000,
    height: 600,
    size: 400,
    rotate: 0,
    tiltX: 0,
    tiltY: 0,
    background: "texture",
    blur: 1,
    noise: 6,
    gain: 1,
    offset: 0,
    cast: [1, 1, 1],
    seed: 99,
  };
}

test("locate: other dark shapes in the picture do not hide the code", () => {
  const a = scene(0, { cx: 0.62, cy: 0.5, size: 330, rotate: 12 });
  paintRect(a, 20, 20, 300, 230, [10, 10, 10]); // a big black block, larger than the code
  assertSameCode(a, "black block");
  const b = scene(1, { cx: 0.66, cy: 0.5, size: 320, rotate: 200 });
  paintRing(b, 10, 10, 400, 24, [0, 0, 0]); // an empty square frame, bigger than the code and just as black
  assertSameCode(b, "empty frame");
});

test("locate: the code inside a tall screenshot-like picture with other content is found", () => {
  const w = 540;
  const h = 1200;
  const shot = new Uint8ClampedArray(w * h * 4).fill(245);
  const img: ImageLike = { width: w, height: h, data: shot };
  for (let y = 0; y < 5; y++) paintRect(img, 30, 40 + y * 30, 300 + y * 20, 10, [40, 40, 40]); // lines of "text"
  // paste the code (380 px) at (80, 400)
  const side = 380;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const sx = Math.min(QR.width - 1, Math.floor((x * QR.width) / side));
      const sy = Math.min(QR.height - 1, Math.floor((y * QR.height) / side));
      const o = ((400 + y) * w + 80 + x) * 4;
      const s = (sy * QR.width + sx) * 4;
      shot[o] = QR.data[s];
      shot[o + 1] = QR.data[s + 1];
      shot[o + 2] = QR.data[s + 2];
    }
  }
  assertSameCode(img, "screenshot");
});

test("locate: a straight QR image is read by partsFromPhoto the direct way too, and returns the same token and drawing", () => {
  const made = qrImageFromParts("0".repeat(4096), bytesToToken(KEY)!);
  assert.equal(made.ok, true);
  if (!made.ok) return;
  const direct = partsFromPhoto(made.value);
  const searched = partsFromPhoto(made.value, { tryDirect: false });
  assert.equal(direct.ok, true);
  assert.equal(searched.ok, true);
  if (direct.ok && searched.ok) assert.deepEqual(direct.value, searched.value);
});

test("locate: partsFromPhoto returns the token and drawing string of a tilted camera frame", () => {
  const r = partsFromPhoto(scene(3, { rotate: 77, tiltX: 25, tiltY: -10, size: 420 }), { tryDirect: false });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.value.token, bytesToToken(KEY));
  assert.equal(r.value.drawing, Array.from(DRAWING).join(""));
});

test("locate: pictures without a code give a clean refusal, never a guess", () => {
  const w = 800;
  const h = 500;
  const noise = new Uint8ClampedArray(w * h * 4);
  const r = rngFrom(5);
  for (let i = 0; i < w * h; i++) {
    const v = Math.floor(r() * 256);
    noise[i * 4] = v;
    noise[i * 4 + 1] = Math.floor(r() * 256);
    noise[i * 4 + 2] = Math.floor(r() * 256);
    noise[i * 4 + 3] = 255;
  }
  const cases: [string, ImageLike][] = [
    ["noise", { width: w, height: h, data: noise }],
    ["white", { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) }],
    ["black", { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(0) }],
  ];
  const ring: ImageLike = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) };
  paintRing(ring, 100, 60, 380, 8, [0, 0, 0]);
  paintRect(ring, 120, 80, 150, 150, [0, 0, 0]);
  cases.push(["a plain black frame with a block", ring]);
  for (const [name, img] of cases) {
    const res = locateAndDecode(img);
    assert.equal(res.ok, false, name);
    assert.equal(partsFromPhoto(img).ok, false, `${name} via partsFromPhoto`);
  }
});

test("locate: a code that is too small in the picture is refused, not misread", () => {
  const res = locateAndDecode(scene(0, { size: 130 }));
  assert.equal(res.ok, false);
  // and a hard case may fail, but when it does succeed the key is right (the key has a checksum)
  for (let i = 0; i < 4; i++) {
    const r = locateAndDecode(scene(i, { size: 250, rotate: i * 70, tiltX: 45 }));
    if (r.ok) assert.deepEqual(Array.from(r.value.key), Array.from(KEY));
  }
});

test("locate: bad input is refused without throwing", () => {
  const message = (img: ImageLike) => {
    const r = locateAndDecode(img);
    return r.ok ? "OK" : r.error;
  };
  assert.equal(message({ width: 0, height: 10, data: new Uint8ClampedArray(0) }), "The image data is not valid.");
  assert.equal(message({ width: 10, height: 10, data: new Uint8ClampedArray(12) }), "The image data is not valid.");
  assert.equal(message({ width: 3.5, height: 10, data: new Uint8ClampedArray(140) }), "The image data is not valid.");
  assert.equal(message({ width: 50, height: 50, data: new Uint8ClampedArray(50 * 50 * 4) }), "The image is too small to read.");
  assert.equal(message({ width: 7000, height: 6000, data: new Uint8ClampedArray(4) }), "The image data is not valid."); // size and data disagree
  const huge = { width: 7000, height: 6000, data: { length: 7000 * 6000 * 4 } as unknown as ArrayLike<number> };
  assert.equal(message(huge), "The image is too large.");
});

test("locate: the corners it reports are within half a pixel of the true corners of the code's frame", () => {
  // The frame's outer edge in the QR image: it starts after the 2-cell white margin (20 px) and ends 20 px before the far side.
  const truthOf = (img: ReturnType<typeof scene>) =>
    [
      [20, 20],
      [740, 20],
      [740, 740],
      [20, 740],
    ].map(([x, y]) => img.project(x, y));
  const cases: Partial<SceneOptions>[] = [
    { rotate: 0 },
    { rotate: 33, tiltX: 25, tiltY: -20 },
    { rotate: 128, tiltX: -20, tiltY: 20 },
    { rotate: 215, tiltX: 30, tiltY: 10, blur: 2 },
    { rotate: 301, tiltX: -10, tiltY: -30, noise: 10 },
    { rotate: 77, size: 340, tiltX: 15 },
  ];
  cases.forEach((extra, i) => {
    const img = scene(i, { size: 400, ...extra });
    const found = locateAndDecode(img);
    assert.equal(found.ok, true, `case ${i}`);
    if (!found.ok) return;
    const truth = truthOf(img);
    assert.equal(found.value.corners.length, 4);
    // which corner comes first is not fixed (it depends on the rotation), so compare all four cyclic starts
    let best = Infinity;
    for (let shift = 0; shift < 4; shift++) {
      let worst = 0;
      for (let j = 0; j < 4; j++) {
        const a = found.value.corners[(j + shift) % 4];
        worst = Math.max(worst, Math.hypot(a.x - truth[j].x, a.y - truth[j].y));
      }
      best = Math.min(best, worst);
    }
    assert.ok(best < 0.45, `case ${i}: corners are ${best.toFixed(2)} px off`);
  });
});

test("locate: demanding frames (small code, strong tilt, blur and noise) are still read exactly", () => {
  let exact = 0;
  const total = 12;
  for (let i = 0; i < total; i++) {
    const r = locateAndDecode(
      scene(i, { size: 400 + (i % 3) * 15, rotate: (i * 47) % 360, tiltX: (i % 2 ? 1 : -1) * (28 + (i % 3) * 4), tiltY: ((i >> 1) % 2 ? 1 : -1) * 15, seed: i + 11 }),
    );
    if (r.ok && Buffer.compare(Buffer.from(r.value.drawing), Buffer.from(DRAWING)) === 0 && Buffer.compare(Buffer.from(r.value.key), Buffer.from(KEY)) === 0) exact++;
    if (r.ok) assert.deepEqual(Array.from(r.value.key), Array.from(KEY), "a code that is read never has a wrong key");
  }
  assert.ok(exact >= total - 1, `only ${exact} of ${total} read exactly`);
});

test("locate: the strict decoder is unchanged - a tilted frame is still refused by decodeImage alone", () => {
  assert.equal(decodeImage(scene(0, { rotate: 30, tiltX: 20 })).ok, false);
});
