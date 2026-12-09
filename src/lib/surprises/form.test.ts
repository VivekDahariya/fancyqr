import assert from "node:assert/strict";
import { test } from "node:test";
import { surpriseInputFromForm } from "./form.ts";
import { parseNewSurprise } from "./validation.ts";

function makeForm(overrides: Record<string, string | File | null> = {}): FormData {
  const fields: Record<string, string | File | null> = {
    title: "Happy Birthday",
    textBody: "Wishing you the best year yet!",
    maxScans: "10",
    maxViewers: "3",
    maxScansPerDevice: "3",
    allowDownload: "on",
    ...overrides,
  };
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) form.set(name, value);
  }
  return form;
}

test("surprise form: a complete form maps to valid typed input", () => {
  const r = parseNewSurprise(surpriseInputFromForm(makeForm()));
  assert.ok(r.ok);
  assert.equal(r.value.title, "Happy Birthday");
  assert.equal(r.value.maxScans, 10);
  assert.equal(r.value.maxViewers, 3);
  assert.equal(r.value.allowDownload, true);
});

test("surprise form: an unchecked checkbox means downloads are not allowed", () => {
  const r = parseNewSurprise(surpriseInputFromForm(makeForm({ allowDownload: null })));
  assert.ok(r.ok);
  assert.equal(r.value.allowDownload, false);
});

test("surprise form: blank, non-numeric, fractional and out-of-range numbers are rejected", () => {
  for (const v of ["", "   ", "abc", "5.5", "0", "-1", "1001"]) {
    const r = parseNewSurprise(surpriseInputFromForm(makeForm({ maxScans: v })));
    assert.equal(r.ok, false, `maxScans=${JSON.stringify(v)}`);
  }
  for (const v of ["", "abc", "2.5", "0", "101"]) {
    const r = parseNewSurprise(surpriseInputFromForm(makeForm({ maxViewers: v })));
    assert.equal(r.ok, false, `maxViewers=${JSON.stringify(v)}`);
  }
});

test("surprise form: missing fields are rejected", () => {
  assert.equal(parseNewSurprise(surpriseInputFromForm(new FormData())).ok, false);
  assert.equal(parseNewSurprise(surpriseInputFromForm(makeForm({ title: null }))).ok, false);
  assert.equal(parseNewSurprise(surpriseInputFromForm(makeForm({ textBody: null }))).ok, false);
});

test("surprise form: a file upload in a text field is rejected", () => {
  const file = new File(["x"], "a.txt");
  assert.equal(parseNewSurprise(surpriseInputFromForm(makeForm({ title: file }))).ok, false);
  assert.equal(parseNewSurprise(surpriseInputFromForm(makeForm({ textBody: file }))).ok, false);
});

test("surprise form: extra fields such as ownerId or scansUsed are never read", () => {
  const form = makeForm();
  form.set("ownerId", "someone-else");
  form.set("shareToken", "x");
  form.set("scansUsed", "0");
  form.set("revoked", "false");
  const input = surpriseInputFromForm(form) as Record<string, unknown>;
  assert.deepEqual(Object.keys(input).sort(), [
    "allowDownload",
    "maxScans",
    "maxScansPerDevice",
    "maxViewers",
    "textBody",
    "title",
  ]);
});

test("surprise form: views per device maps to a number, must be 1..total views, and cannot be omitted", () => {
  const r = parseNewSurprise(surpriseInputFromForm(makeForm({ maxScansPerDevice: "4" })));
  assert.ok(r.ok);
  assert.equal(r.value.maxScansPerDevice, 4);
  // makeForm uses 10 total views, so 11 is above the total
  for (const v of ["", "  ", "abc", "0", "2.5", "11"]) {
    const bad = parseNewSurprise(surpriseInputFromForm(makeForm({ maxScansPerDevice: v })));
    assert.equal(bad.ok, false, `maxScansPerDevice=${JSON.stringify(v)}`);
  }
  // a forged form that leaves the field out is rejected rather than skipping the cap
  assert.equal(parseNewSurprise(surpriseInputFromForm(makeForm({ maxScansPerDevice: null }))).ok, false);
});
