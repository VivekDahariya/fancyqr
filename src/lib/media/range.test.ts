import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRange } from "./range.ts";

const partial = (start: number, end: number) => ({ kind: "partial", range: { start, end } });

test("range: no header, or one that is not a byte range, means the whole file", () => {
  assert.deepEqual(parseRange(null, 100), { kind: "full" });
  for (const h of ["", "bytes=", "bytes=-", "items=0-5", "bytes 0-5", "bytes=a-b", "bytes=0-5,10-20", "bytes=5-2", "bytes= 0-5", "BYTES=0-5"]) {
    assert.deepEqual(parseRange(h, 100), { kind: "full" }, h);
  }
});

test("range: closed, open-ended and suffix ranges", () => {
  assert.deepEqual(parseRange("bytes=0-9", 100), partial(0, 9));
  assert.deepEqual(parseRange("bytes=10-", 100), partial(10, 99));
  assert.deepEqual(parseRange("bytes=-10", 100), partial(90, 99));
  assert.deepEqual(parseRange("bytes=99-99", 100), partial(99, 99));
  assert.deepEqual(parseRange("bytes=0-0", 100), partial(0, 0));
  assert.deepEqual(parseRange(" bytes=0-9 ", 100), partial(0, 9));
});

test("range: the end is clamped to the last byte, a suffix longer than the file is the whole file", () => {
  assert.deepEqual(parseRange("bytes=90-5000", 100), partial(90, 99));
  assert.deepEqual(parseRange("bytes=-5000", 100), partial(0, 99));
});

test("range: a range that starts after the end is unsatisfiable, so is a zero-length suffix or an empty file", () => {
  assert.deepEqual(parseRange("bytes=100-", 100), { kind: "unsatisfiable" });
  assert.deepEqual(parseRange("bytes=100-200", 100), { kind: "unsatisfiable" });
  assert.deepEqual(parseRange("bytes=-0", 100), { kind: "unsatisfiable" });
  assert.deepEqual(parseRange("bytes=0-5", 0), { kind: "unsatisfiable" });
});

test("range: absurdly large numbers are not trusted", () => {
  assert.deepEqual(parseRange("bytes=0-99999999999999999999999", 100), { kind: "full" });
  assert.deepEqual(parseRange("bytes=99999999999999999999999-", 100), { kind: "full" });
  assert.deepEqual(parseRange("bytes=-99999999999999999999999", 100), { kind: "unsatisfiable" });
});
