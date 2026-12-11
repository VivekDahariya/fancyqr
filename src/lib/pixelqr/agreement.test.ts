import test from "node:test";
import assert from "node:assert/strict";
import { createAgreement } from "./agreement.ts";

test("agreement: the same reading twice in a row is confirmed, once is not", () => {
  const a = createAgreement();
  assert.equal(a.push("A"), null);
  assert.equal(a.push("A"), "A");
});

test("agreement: a different reading restarts the count", () => {
  const a = createAgreement();
  assert.equal(a.push("A"), null);
  assert.equal(a.push("B"), null);
  assert.equal(a.push("A"), null);
  assert.equal(a.push("A"), "A");
});

test("agreement: a few empty frames in between do not break a run, a long gap does", () => {
  const a = createAgreement({ maxGap: 3 });
  assert.equal(a.push("A"), null);
  for (let i = 0; i < 3; i++) assert.equal(a.push(null), null);
  assert.equal(a.push("A"), "A");
  const b = createAgreement({ maxGap: 3 });
  assert.equal(b.push("A"), null);
  for (let i = 0; i < 4; i++) assert.equal(b.push(null), null);
  assert.equal(b.push("A"), null, "the run was forgotten");
  assert.equal(b.push("A"), "A");
});

test("agreement: reset forgets everything, and three readings are needed when asked", () => {
  const a = createAgreement({ needed: 3 });
  a.push("A");
  a.push("A");
  a.reset();
  assert.equal(a.push("A"), null);
  assert.equal(a.push("A"), null);
  assert.equal(a.push("A"), "A");
});

test("agreement: empty frames alone never confirm anything", () => {
  const a = createAgreement();
  for (let i = 0; i < 50; i++) assert.equal(a.push(null), null);
});
