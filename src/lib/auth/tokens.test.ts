import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hashToken,
  isSessionToken,
  isShareToken,
  newId,
  newSessionToken,
  newShareToken,
} from "./tokens.ts";

test("session token: 43-char base64url, stored hash is 64 hex and differs from token", () => {
  const { token, tokenHash } = newSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(tokenHash, /^[0-9a-f]{64}$/);
  assert.notEqual(token, tokenHash);
  assert.equal(hashToken(token), tokenHash);
});

test("hashToken matches the SHA-256 known vector for 'abc'", () => {
  assert.equal(
    hashToken("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("share token: 22-char base64url", () => {
  assert.match(newShareToken(), /^[A-Za-z0-9_-]{22}$/);
});

test("1000 session tokens, share tokens and ids are all unique", () => {
  const sessions = new Set<string>();
  const shares = new Set<string>();
  const ids = new Set<string>();
  for (let i = 0; i < 1000; i++) {
    sessions.add(newSessionToken().token);
    shares.add(newShareToken());
    ids.add(newId());
  }
  assert.equal(sessions.size, 1000);
  assert.equal(shares.size, 1000);
  assert.equal(ids.size, 1000);
});

test("validators accept real tokens and reject malformed input", () => {
  assert.equal(isSessionToken(newSessionToken().token), true);
  assert.equal(isShareToken(newShareToken()), true);
  const badShare = [
    "",
    "a".repeat(21),
    "a".repeat(23),
    "a".repeat(22) + "\n",
    "a".repeat(21) + "=",
    "a".repeat(21) + "/",
    "../../etc/passwd",
    "' OR 1=1 --",
  ];
  for (const b of badShare) assert.equal(isShareToken(b), false, JSON.stringify(b));
  assert.equal(isSessionToken("a".repeat(42)), false);
  assert.equal(isSessionToken("a".repeat(44)), false);
  assert.equal(isShareToken(undefined), false);
  assert.equal(isShareToken(12345), false);
  assert.equal(isSessionToken(null), false);
  // a share token must not pass as a session token and vice versa
  assert.equal(isSessionToken(newShareToken()), false);
  assert.equal(isShareToken(newSessionToken().token), false);
});

test("newId is a UUID v4", () => {
  assert.match(
    newId(),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
});
