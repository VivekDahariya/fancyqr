import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseEmail,
  parseLoginPassword,
  parseNewPassword,
  parseSignup,
} from "./validation.ts";

test("parseEmail trims and lowercases", () => {
  assert.deepEqual(parseEmail("  A@Example.COM \n"), { ok: true, value: "a@example.com" });
});

test("parseEmail rejects malformed input, including header-injection attempts", () => {
  const bad: unknown[] = [
    "",
    "plain",
    "a@b",
    "@example.com",
    "a@@example.com",
    "a b@example.com",
    "a@exa mple.com",
    "a@example.com\nBcc: evil@example.com",
    undefined,
    null,
    42,
    {},
  ];
  for (const b of bad) {
    assert.equal(parseEmail(b).ok, false, JSON.stringify(b));
  }
});

test("parseEmail enforces the 254-character maximum", () => {
  assert.equal(parseEmail("a".repeat(242) + "@example.com").ok, true); // 254 chars
  assert.equal(parseEmail("a".repeat(243) + "@example.com").ok, false); // 255 chars
});

test("parseNewPassword enforces 8-128 characters", () => {
  assert.equal(parseNewPassword("a".repeat(7)).ok, false);
  assert.equal(parseNewPassword("a".repeat(8)).ok, true);
  assert.equal(parseNewPassword("a".repeat(128)).ok, true);
  assert.equal(parseNewPassword("a".repeat(129)).ok, false);
});

test("parseNewPassword rejects whitespace-only and non-string input", () => {
  assert.equal(parseNewPassword(" ".repeat(10)).ok, false);
  for (const b of [undefined, null, 12345678, ["abcdefgh"]]) {
    assert.equal(parseNewPassword(b).ok, false);
  }
});

test("parseLoginPassword accepts any non-empty string up to 1024, nothing else", () => {
  assert.equal(parseLoginPassword("a").ok, true);
  assert.equal(parseLoginPassword("a".repeat(1024)).ok, true);
  assert.equal(parseLoginPassword("").ok, false);
  assert.equal(parseLoginPassword("a".repeat(1025)).ok, false);
  assert.equal(parseLoginPassword(undefined).ok, false);
});

test("parseSignup returns normalized values, or the first error", () => {
  assert.deepEqual(parseSignup({ email: " X@Y.io ", password: "longenough1" }), {
    ok: true,
    value: { email: "x@y.io", password: "longenough1" },
  });
  const badEmail = parseSignup({ email: "nope", password: "longenough1" });
  assert.equal(badEmail.ok, false);
  const badPass = parseSignup({ email: "x@y.io", password: "short" });
  assert.equal(badPass.ok, false);
});

test("error messages never echo the submitted input", () => {
  const secret = "my-secret-pw";
  const r1 = parseNewPassword(secret.slice(0, 7));
  const r2 = parseEmail("zzz-not-an-email-" + secret);
  for (const r of [r1, r2]) {
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.includes("secret"), false);
  }
});
