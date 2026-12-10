import { test } from "node:test";
import assert from "node:assert/strict";
import { IMAGE_EXTENSION, IMAGE_MIME, sniffImage } from "./sniff.ts";

const bytes = (...n: number[]) => new Uint8Array(n);
const ascii = (s: string) => new TextEncoder().encode(s);

test("sniff: JPEG, PNG and WebP are recognised by their first bytes", () => {
  assert.equal(sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)), "jpeg");
  assert.equal(sniffImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0)), "png");
  const webp = new Uint8Array([...ascii("RIFF"), 0x10, 0, 0, 0, ...ascii("WEBP"), ...ascii("VP8 ")]);
  assert.equal(sniffImage(webp), "webp");
});

test("sniff: everything else is refused, however it is named", () => {
  assert.equal(sniffImage(new Uint8Array(0)), null);
  assert.equal(sniffImage(bytes(0xff, 0xd8)), null, "too short for JPEG");
  assert.equal(sniffImage(bytes(0x89, 0x50, 0x4e, 0x47)), null, "truncated PNG signature");
  assert.equal(sniffImage(ascii("GIF89a....")), null);
  assert.equal(sniffImage(ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(sniffImage(ascii("<!doctype html><script>alert(1)</script>")), null);
  assert.equal(sniffImage(ascii("%PDF-1.7")), null);
  assert.equal(sniffImage(new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE")])), null, "RIFF but not WebP");
  assert.equal(sniffImage(new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEB")])), null, "truncated");
  assert.equal(sniffImage(ascii("....ftypmp42")), null, "video is not an image");
  assert.equal(sniffImage(bytes(0x00, 0xff, 0xd8, 0xff)), null, "a signature must be at the very start");
});

test("sniff: every format has a mime type and a file extension", () => {
  assert.deepEqual(IMAGE_MIME, { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" });
  assert.deepEqual(IMAGE_EXTENSION, { jpeg: "jpg", png: "png", webp: "webp" });
});
