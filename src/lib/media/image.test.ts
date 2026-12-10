import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { MEDIA_LIMITS } from "./config.ts";
import { IMAGE_MAX_SIDE, processImage } from "./image.ts";
import { MSG_BAD_IMAGE, MSG_EMPTY_FILE, MSG_IMAGE_TOO_BIG, MSG_IMAGE_TYPE } from "./messages.ts";
import { SECRET, containsText, jpeg, png, pngWithTextChunk, webp } from "./test-images.ts";

const text = (s: string) => new TextEncoder().encode(s);

test("image: a JPEG with camera and GPS data comes out without any of it", async () => {
  const input = await jpeg(300, 200, { exif: true });
  assert.ok(containsText(input, SECRET), "the test picture really carries the secret");
  assert.ok((await sharp(input).metadata()).exif, "and has EXIF");
  const r = await processImage(input);
  assert.ok(r.ok);
  assert.equal(containsText(r.value.data, SECRET), false);
  const meta = await sharp(r.value.data).metadata();
  assert.equal(meta.exif, undefined);
  assert.equal(meta.icc, undefined);
  assert.equal(r.value.format, "jpeg");
  assert.equal(r.value.mime, "image/jpeg");
});

test("image: data hidden after the end of a JPEG does not survive", async () => {
  const base = await jpeg(100, 100);
  const withTrailer = new Uint8Array([...base, ...text("HIDDEN-PAYLOAD-XYZ<script>alert(1)</script>")]);
  assert.ok(containsText(withTrailer, "HIDDEN-PAYLOAD-XYZ"));
  const r = await processImage(withTrailer);
  assert.ok(r.ok);
  assert.equal(containsText(r.value.data, "HIDDEN-PAYLOAD-XYZ"), false);
  assert.equal(containsText(r.value.data, "<script>"), false);
});

test("image: a PNG text chunk does not survive", async () => {
  const input = pngWithTextChunk(await png(50, 50), SECRET);
  assert.ok(containsText(input, SECRET));
  assert.equal((await sharp(input).metadata()).format, "png", "the doctored picture is still a valid PNG");
  const r = await processImage(input);
  assert.ok(r.ok);
  assert.equal(containsText(r.value.data, SECRET), false);
  assert.equal(r.value.format, "png");
});

test("image: a phone photo stays upright (orientation is applied to the pixels, then dropped)", async () => {
  const input = await jpeg(40, 20, { orientation: 6 }); // stored wide, meant to be shown tall
  assert.equal((await sharp(input).metadata()).orientation, 6);
  const r = await processImage(input);
  assert.ok(r.ok);
  assert.deepEqual([r.value.width, r.value.height], [20, 40]);
  const meta = await sharp(r.value.data).metadata();
  assert.equal(meta.orientation, undefined);
  assert.deepEqual([meta.width, meta.height], [20, 40]);
});

test("image: big pictures are scaled down to the longest side, small ones are not enlarged", async () => {
  const big = await processImage(await jpeg(4000, 3000));
  assert.ok(big.ok);
  assert.deepEqual([big.value.width, big.value.height], [IMAGE_MAX_SIDE, 1800]);
  const tall = await processImage(await png(1000, 5000));
  assert.ok(tall.ok);
  assert.deepEqual([tall.value.width, tall.value.height], [480, IMAGE_MAX_SIDE]);
  const small = await processImage(await jpeg(64, 48));
  assert.ok(small.ok);
  assert.deepEqual([small.value.width, small.value.height], [64, 48]);
});

test("image: the format is the one the bytes really are, and transparency is kept", async () => {
  const w = await processImage(await webp(30, 30));
  assert.ok(w.ok && w.value.format === "webp" && w.value.mime === "image/webp");
  assert.equal((await sharp(w.value.data).metadata()).format, "webp");
  const p = await processImage(await png(30, 30, true));
  assert.ok(p.ok && p.value.format === "png");
  assert.equal((await sharp(p.value.data).metadata()).hasAlpha, true);
});

test("image: the reported size is the stored picture's size", async () => {
  const r = await processImage(await jpeg(123, 77));
  assert.ok(r.ok);
  const meta = await sharp(r.value.data).metadata();
  assert.deepEqual([r.value.width, r.value.height], [meta.width, meta.height]);
});

test("image: empty, oversized and non-image files are refused with a clear message", async () => {
  assert.deepEqual(await processImage(new Uint8Array(0)), { ok: false, error: MSG_EMPTY_FILE });
  assert.deepEqual(await processImage(new Uint8Array(MEDIA_LIMITS.imageBytes + 1)), { ok: false, error: MSG_IMAGE_TOO_BIG });
  for (const bad of ["<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>", "<!doctype html><h1>hi</h1>", "GIF89a....", "%PDF-1.4", "just some text"]) {
    assert.deepEqual(await processImage(text(bad)), { ok: false, error: MSG_IMAGE_TYPE }, bad);
  }
  assert.deepEqual(await processImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])), { ok: false, error: MSG_BAD_IMAGE }, "right signature, not a picture");
  assert.deepEqual(await processImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])), { ok: false, error: MSG_BAD_IMAGE });
});

test("image: a truncated picture is refused rather than half-stored", async () => {
  const full = await jpeg(400, 400);
  const cut = full.subarray(0, Math.floor(full.length / 2));
  const r = await processImage(cut);
  assert.equal(r.ok, false);
});

test("image: a tiny file that holds a gigantic picture is refused without decoding it", async () => {
  const bomb = new Uint8Array(await sharp({ create: { width: 8000, height: 8000, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png({ compressionLevel: 9 }).toBuffer());
  assert.ok(bomb.length < MEDIA_LIMITS.imageBytes, "small file");
  assert.deepEqual(await processImage(bomb), { ok: false, error: MSG_BAD_IMAGE });
});

test("image: a small file that would grow past the limit when re-encoded is refused, not stored", async () => {
  const side = 2200;
  const noise = Buffer.alloc(side * side * 3);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) >>> 24);
  const palette = Array.from({ length: 256 }, (_, i) => [i, (i * 7) % 256, (i * 13) % 256]);
  for (let i = 0; i < side * side; i++) noise.set(palette[rnd()], i * 3);
  // 256-colour PNG: about 1 byte per pixel in, about 3 bytes per pixel out.
  const input = new Uint8Array(await sharp(noise, { raw: { width: side, height: side, channels: 3 } }).png({ palette: true, colours: 256, quality: 100, effort: 1, dither: 0 }).toBuffer());
  assert.ok(input.length <= MEDIA_LIMITS.imageBytes, `input is within the limit (${input.length})`);
  const r = await processImage(input);
  assert.equal(r.ok, false, "refused"); // compare only ok/error: a failing run must not try to print megabytes
  assert.equal(!r.ok && r.error, MSG_IMAGE_TOO_BIG);
});
