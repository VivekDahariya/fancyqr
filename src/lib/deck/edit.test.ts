import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMITS } from "./config.ts";
import { addSlide, blankSlide, countElements, removeSlide } from "./edit.ts";
import { emptyDeck, parseDeck } from "./validate.ts";

test("edit: addSlide adds a blank slide at the end and selects it", () => {
  const d = emptyDeck();
  const r = addSlide(d);
  assert.ok(r);
  assert.equal(r.deck.slides.length, 2);
  assert.equal(r.index, 1);
  assert.deepEqual(r.deck.slides[1], blankSlide());
  assert.equal(d.slides.length, 1, "the input is not changed");
  assert.ok(parseDeck(r.deck).ok);
});

test("edit: addSlide stops at the maximum", () => {
  let d = emptyDeck();
  for (let i = 1; i < LIMITS.slides; i++) {
    const r = addSlide(d);
    assert.ok(r);
    d = r.deck;
  }
  assert.equal(d.slides.length, LIMITS.slides);
  assert.equal(addSlide(d), null);
  assert.ok(parseDeck(d).ok);
});

test("edit: new slides do not share one object", () => {
  const a = addSlide(emptyDeck());
  assert.ok(a);
  const b = addSlide(a.deck);
  assert.ok(b);
  assert.notEqual(b.deck.slides[1], b.deck.slides[2]);
  assert.notEqual(b.deck.slides[1].elements, b.deck.slides[2].elements);
});

test("edit: removeSlide keeps at least one slide and picks the next slide to show", () => {
  assert.equal(removeSlide(emptyDeck(), 0), null);
  let d = emptyDeck();
  for (let i = 0; i < 3; i++) d = addSlide(d)!.deck;
  d.slides[0].background = { kind: "solid", color: "#111111" };
  d.slides[1].background = { kind: "solid", color: "#222222" };
  d.slides[2].background = { kind: "solid", color: "#333333" };
  d.slides[3].background = { kind: "solid", color: "#444444" };

  const mid = removeSlide(d, 1);
  assert.ok(mid);
  assert.deepEqual(mid.deck.slides.map((s) => (s.background.kind === "solid" ? s.background.color : "")), ["#111111", "#333333", "#444444"]);
  assert.equal(mid.index, 1, "the slide that took its place");

  const last = removeSlide(d, 3);
  assert.ok(last);
  assert.equal(last.deck.slides.length, 3);
  assert.equal(last.index, 2, "the new last slide");

  const first = removeSlide(d, 0);
  assert.ok(first);
  assert.equal(first.index, 0);
  assert.equal(d.slides.length, 4, "the input is not changed");
});

test("edit: removeSlide rejects an index that is not a slide", () => {
  let d = emptyDeck();
  d = addSlide(d)!.deck;
  for (const i of [-1, 2, 99, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(removeSlide(d, i), null, String(i));
});

test("edit: countElements adds up every slide", () => {
  const d = emptyDeck();
  assert.equal(countElements(d), 0);
  d.slides[0].elements.push({ id: "a", type: "emoji", emoji: "🎉", x: 0, y: 0, w: 0.1, h: 0.1, rotation: 0 });
  const r = addSlide(d)!;
  r.deck.slides[1].elements.push({ id: "b", type: "emoji", emoji: "🎉", x: 0, y: 0, w: 0.1, h: 0.1, rotation: 0 });
  assert.equal(countElements(r.deck), 2);
});
