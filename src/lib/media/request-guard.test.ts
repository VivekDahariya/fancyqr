import { test } from "node:test";
import assert from "node:assert/strict";
import { declaredLength, isSameOrigin } from "./request-guard.ts";

test("guard: only a page of this site may upload", () => {
  assert.equal(isSameOrigin("https://fancyqr.example", "fancyqr.example"), true);
  assert.equal(isSameOrigin("http://localhost:3000", "localhost:3000"), true);
  assert.equal(isSameOrigin("https://evil.example", "fancyqr.example"), false);
  assert.equal(isSameOrigin("https://fancyqr.example.evil.com", "fancyqr.example"), false);
  assert.equal(isSameOrigin("https://fancyqr.example:8443", "fancyqr.example"), false, "a different port is a different site");
  assert.equal(isSameOrigin(null, "fancyqr.example"), false);
  assert.equal(isSameOrigin("https://fancyqr.example", null), false);
  assert.equal(isSameOrigin("null", "fancyqr.example"), false);
  assert.equal(isSameOrigin("not a url", "fancyqr.example"), false);
  assert.equal(isSameOrigin("", ""), false);
});

test("guard: the declared body size must be a plain number", () => {
  assert.equal(declaredLength("0"), 0);
  assert.equal(declaredLength("1048576"), 1048576);
  for (const bad of [null, "", "-1", "1e6", "12.5", " 12", "12 ", "0x10", "abc", "1234567890123"]) assert.equal(declaredLength(bad), null, String(bad));
});
