import assert from "node:assert/strict";
import { test } from "node:test";
import { parseClientIp } from "./ip.ts";

test("parseClientIp prefers x-real-ip over x-forwarded-for", () => {
  assert.equal(parseClientIp("203.0.113.7", "198.51.100.1"), "203.0.113.7");
});

test("parseClientIp falls back to the first x-forwarded-for entry", () => {
  assert.equal(parseClientIp(null, "198.51.100.1, 10.0.0.1"), "198.51.100.1");
  assert.equal(parseClientIp("", "198.51.100.1"), "198.51.100.1");
});

test("parseClientIp trims whitespace and lowercases IPv6", () => {
  assert.equal(parseClientIp("  2001:DB8::1  ", null), "2001:db8::1");
});

test("parseClientIp returns unknown for malformed or oversized values", () => {
  assert.equal(parseClientIp("1.2.3.4 <script>", null), "unknown");
  assert.equal(parseClientIp("not an ip", null), "unknown");
  assert.equal(parseClientIp("1".repeat(65), null), "unknown");
  assert.equal(parseClientIp(null, "evil'; DROP TABLE users;--"), "unknown");
});

test("parseClientIp returns unknown when no header is present", () => {
  assert.equal(parseClientIp(null, null), "unknown");
  assert.equal(parseClientIp("", ""), "unknown");
  assert.equal(parseClientIp(" ", ","), "unknown");
});
