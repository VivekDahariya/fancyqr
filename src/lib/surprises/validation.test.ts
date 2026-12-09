import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNewSurprise } from "./validation.ts";

const valid = { title: "  Happy Birthday!  ", textBody: " Hope it's great ", maxScans: 5, maxViewers: 2 };

test("parseNewSurprise accepts valid input, trims, and defaults allowDownload to false", () => {
  assert.deepEqual(parseNewSurprise(valid), {
    ok: true,
    value: { title: "Happy Birthday!", textBody: "Hope it's great", maxScans: 5, maxViewers: 2, maxScansPerDevice: 5, allowDownload: false },
  });
  const r = parseNewSurprise({ ...valid, allowDownload: true });
  assert.equal(r.ok && r.value.allowDownload, true);
});

test("parseNewSurprise rejects bad titles", () => {
  for (const title of ["", "   ", "a".repeat(101), undefined, 5, null]) {
    assert.equal(parseNewSurprise({ ...valid, title }).ok, false, JSON.stringify(title));
  }
  assert.equal(parseNewSurprise({ ...valid, title: "a".repeat(100) }).ok, true);
});

test("parseNewSurprise rejects empty or oversized messages", () => {
  for (const textBody of ["", "  ", "a".repeat(2001), undefined, 5]) {
    assert.equal(parseNewSurprise({ ...valid, textBody }).ok, false, JSON.stringify(textBody));
  }
  assert.equal(parseNewSurprise({ ...valid, textBody: "a".repeat(2000) }).ok, true);
});

test("parseNewSurprise enforces maxScans 1..1000, whole numbers only", () => {
  for (const maxScans of [0, -1, 1001, 1.5, NaN, Infinity, "5", null, undefined]) {
    assert.equal(parseNewSurprise({ ...valid, maxScans }).ok, false, String(maxScans));
  }
  assert.equal(parseNewSurprise({ ...valid, maxScans: 1 }).ok, true);
  assert.equal(parseNewSurprise({ ...valid, maxScans: 1000 }).ok, true);
});

test("parseNewSurprise enforces maxViewers 1..100, whole numbers only", () => {
  for (const maxViewers of [0, 101, 2.5, "3", undefined]) {
    assert.equal(parseNewSurprise({ ...valid, maxViewers }).ok, false, String(maxViewers));
  }
  assert.equal(parseNewSurprise({ ...valid, maxViewers: 100 }).ok, true);
});

test("parseNewSurprise requires allowDownload to be a boolean when present", () => {
  assert.equal(parseNewSurprise({ ...valid, allowDownload: "true" }).ok, false);
  assert.equal(parseNewSurprise({ ...valid, allowDownload: 1 }).ok, false);
});

test("parseNewSurprise rejects non-object input", () => {
  for (const b of [undefined, null, "x", 5, []]) {
    assert.equal(parseNewSurprise(b).ok, false, JSON.stringify(b));
  }
});

test("parseNewSurprise: maxScansPerDevice defaults to maxScans and must be 1..maxScans", () => {
  const d = parseNewSurprise(valid);
  assert.ok(d.ok);
  assert.equal(d.value.maxScansPerDevice, 5);
  const two = parseNewSurprise({ ...valid, maxScansPerDevice: 2 });
  assert.ok(two.ok);
  assert.equal(two.value.maxScansPerDevice, 2);
  assert.equal(parseNewSurprise({ ...valid, maxScansPerDevice: 5 }).ok, true);
  for (const v of [0, -1, 6, 1.5, "2", null, NaN]) {
    assert.equal(parseNewSurprise({ ...valid, maxScansPerDevice: v }).ok, false, String(v));
  }
});
