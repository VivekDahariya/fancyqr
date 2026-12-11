import { test } from "node:test";
import assert from "node:assert/strict";
import { MEDIA_TYPES } from "./config.ts";
import { attachmentDisposition, downloadFilename } from "./download-name.ts";

const ID = "3fa85f64-5717-4562-b3fc-2c963f66afa6";

test("download name: kind, id and the extension of the recorded type", () => {
  assert.equal(downloadFilename("image", "image/jpeg", ID), "fancyqr-picture-3fa85f64.jpg");
  assert.equal(downloadFilename("image", "image/png", ID), "fancyqr-picture-3fa85f64.png");
  assert.equal(downloadFilename("image", "image/webp", ID), "fancyqr-picture-3fa85f64.webp");
  assert.equal(downloadFilename("video", "video/mp4", ID), "fancyqr-video-3fa85f64.mp4");
  assert.equal(downloadFilename("video", "video/webm", ID), "fancyqr-video-3fa85f64.webm");
});

test("download name: the id part is always lower case", () => {
  assert.equal(downloadFilename("image", "image/jpeg", "3FA85F64-5717-4562-B3FC-2C963F66AFA6"), "fancyqr-picture-3fa85f64.jpg");
});

test("download name: every type a file can have gets a real extension", () => {
  for (const [mime, kind] of Object.entries(MEDIA_TYPES)) {
    const name = downloadFilename(kind, mime, ID);
    assert.doesNotMatch(name, /\.bin$/, mime);
    assert.match(name, /^fancyqr-(picture|video)-[0-9a-f]{8}\.[a-z0-9]+$/, mime);
  }
});

test("download name: two files of one surprise get different names", () => {
  assert.notEqual(downloadFilename("image", "image/jpeg", ID), downloadFilename("image", "image/jpeg", "9aa85f64-5717-4562-b3fc-2c963f66afa6"));
});

test("download name: an unknown type or a strange id still gives a plain, safe name", () => {
  assert.equal(downloadFilename("image", "text/html", ID), "fancyqr-picture-3fa85f64.bin");
  assert.equal(downloadFilename("image", "__proto__", ID), "fancyqr-picture-3fa85f64.bin");
  assert.equal(downloadFilename("image", "constructor", ID), "fancyqr-picture-3fa85f64.bin");
  for (const id of ["", "../../etc/passwd", 'a"b\r\nSet-Cookie: x=1', "ZZZ"]) {
    const name = downloadFilename("video", "video/mp4", id);
    assert.match(name, /^[A-Za-z0-9._-]+$/, JSON.stringify(id));
  }
  assert.equal(downloadFilename("video", "video/mp4", "ZZZ"), "fancyqr-video-file.mp4");
});

test("download name: the header saves the file under exactly that name", () => {
  assert.equal(attachmentDisposition("fancyqr-picture-3fa85f64.jpg"), 'attachment; filename="fancyqr-picture-3fa85f64.jpg"');
});

test("download name: a name with anything unusual is replaced, never escaped into the header", () => {
  for (const bad of ['a"b.jpg', "a\r\nX: y.jpg", "../a.jpg", "a b.jpg", "é.jpg", "", "a".repeat(81) + ".jpg", "a;b.jpg", "a/b.jpg"]) {
    assert.equal(attachmentDisposition(bad), 'attachment; filename="fancyqr-download"', JSON.stringify(bad));
  }
  assert.equal(attachmentDisposition("a".repeat(80)), `attachment; filename="${"a".repeat(80)}"`);
});
