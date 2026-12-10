import { test } from "node:test";
import assert from "node:assert/strict";
import { newElementId } from "./ids.ts";
import { TEMPLATES, buildTemplate } from "./templates.ts";
import { parseDeck } from "./validate.ts";

const ID = /^[A-Za-z0-9_-]{1,36}$/;

function ids(deck: { slides: { elements: { id: string }[] }[] }): string[] {
  return deck.slides.flatMap((s) => s.elements.map((e) => e.id));
}

test("templates: the five starting points are offered in order", () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ["blank", "title-message", "photo-caption", "photo-collage", "big-wish"]);
  assert.ok(TEMPLATES.every((t) => t.name.length > 0 && t.description.length > 0));
});

test("templates: the photo templates wait for photo upload, the others are available", () => {
  const avail = Object.fromEntries(TEMPLATES.map((t) => [t.id, t.available]));
  assert.deepEqual(avail, { blank: true, "title-message": true, "photo-caption": false, "photo-collage": false, "big-wish": true });
  assert.equal(buildTemplate("photo-caption"), null);
  assert.equal(buildTemplate("photo-collage"), null);
});

test("templates: every available template builds a valid deck exactly as the validator would store it", () => {
  for (const t of TEMPLATES.filter((x) => x.available)) {
    const d = buildTemplate(t.id);
    assert.ok(d, t.id);
    const parsed = parseDeck(d);
    assert.ok(parsed.ok, `${t.id}: ${parsed.ok ? "" : parsed.error}`);
    assert.deepEqual(parsed.ok && parsed.value, d, `${t.id} is already clean`);
    assert.equal(d.slides.length, 1);
    assert.equal(d.ratio, "1:1");
  }
});

test("templates: blank has no elements, the others have some", () => {
  assert.equal(buildTemplate("blank")!.slides[0].elements.length, 0);
  assert.ok(buildTemplate("title-message")!.slides[0].elements.length >= 2);
  assert.equal(buildTemplate("big-wish")!.slides[0].background.kind, "gradient");
});

test("templates: ids are valid, unique within a deck, and new on every build", () => {
  const a = ids(buildTemplate("title-message")!);
  const b = ids(buildTemplate("title-message")!);
  assert.equal(new Set(a).size, a.length);
  assert.ok(a.every((i) => ID.test(i)));
  assert.equal(a.filter((i) => b.includes(i)).length, 0);
});

test("templates: unknown or hostile ids build nothing", () => {
  for (const x of ["nope", "", "__proto__", "constructor", "toString", "hasOwnProperty", null, undefined, 5, {}, ["blank"]]) {
    assert.equal(buildTemplate(x), null, String(x));
  }
});

test("ids: element ids match the validator pattern and do not repeat", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const id = newElementId();
    assert.match(id, ID);
    assert.equal(id.length, 17);
    assert.ok(!seen.has(id));
    seen.add(id);
  }
});
