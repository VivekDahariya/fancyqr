import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "./password.ts";

test("hash then verify succeeds, with parameters embedded in the hash", async () => {
  const h = await hashPassword("correct horse battery staple");
  assert.ok(h.startsWith("scrypt$65536$8$2$"));
  assert.equal(await verifyPassword("correct horse battery staple", h), true);
});

test("wrong password fails", async () => {
  const h = await hashPassword("correct horse battery staple");
  assert.equal(await verifyPassword("correct horse battery stapl", h), false);
});

test("same password hashes differently (random salt)", async () => {
  const a = await hashPassword("same-password");
  const b = await hashPassword("same-password");
  assert.notEqual(a, b);
});

test("unicode: composed and decomposed forms verify the same", async () => {
  const h = await hashPassword("caf\u00e9-pass");
  assert.equal(await verifyPassword("cafe\u0301-pass", h), true);
});

test("malformed stored hashes return false and never throw", async () => {
  const bad = [
    "",
    "x",
    "scrypt$1$2",
    "bcrypt$65536$8$2$AA==$AA==",
    "scrypt$abc$8$2$AA==$AA==",
    "scrypt$65536$8$2$$",
    "scrypt$4294967296$8$2$AA==$AA==",
    "scrypt$65537$8$2$AA==$AA==",
  ];
  for (const b of bad) {
    assert.equal(await verifyPassword("whatever", b), false, b);
  }
});

test("empty and oversized passwords are rejected", async () => {
  await assert.rejects(() => hashPassword(""), RangeError);
  await assert.rejects(() => hashPassword("a".repeat(1025)), RangeError);
  const h = await hashPassword("ok-password");
  assert.equal(await verifyPassword("a".repeat(1025), h), false);
});
