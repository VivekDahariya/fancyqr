import { test } from "node:test";
import assert from "node:assert/strict";
import { RATIOS } from "./config.ts";
import { buildTemplate } from "./templates.ts";
import type { Deck } from "./types.ts";
import { parseDeck } from "./validate.ts";
import { addSlideEverywhere, removeSlideEverywhere, switchRatio, type Variants } from "./variants.ts";

const start = () => buildTemplate("title-message")!;

function wander(deck: Deck, variants: Variants, path: (typeof RATIOS)[number][]) {
  let state = { deck, variants };
  for (const to of path) state = switchRatio(state.deck, state.variants, to);
  return state;
}

test("variants: switching to the same shape changes nothing", () => {
  const d = start();
  const r = switchRatio(d, {}, "1:1");
  assert.equal(r.deck, d);
  assert.deepEqual(r.variants, {});
});

test("variants: the first switch maps the content and remembers where it came from", () => {
  const d = start();
  const r = switchRatio(d, {}, "16:9");
  assert.equal(r.deck.ratio, "16:9");
  assert.equal(r.variants["1:1"], d);
  assert.ok(parseDeck(r.deck).ok);
});

test("variants: going to another shape and back restores the original exactly", () => {
  for (const a of RATIOS) {
    for (const b of RATIOS) {
      if (a === b) continue;
      const d = { ...start(), ratio: a } as Deck;
      const back = wander(d, {}, [b, a]);
      assert.deepEqual(back.deck, d, `${a} -> ${b} -> ${a}`);
    }
  }
});

test("variants: a longer wander through all shapes still returns to the original and to each visited version", () => {
  const d = start();
  const s1 = switchRatio(d, {}, "9:16");
  const s2 = switchRatio(s1.deck, s1.variants, "16:9");
  const s3 = switchRatio(s2.deck, s2.variants, "1:1");
  assert.deepEqual(s3.deck, d);
  const s4 = switchRatio(s3.deck, s3.variants, "9:16");
  assert.deepEqual(s4.deck, s1.deck, "the 9:16 version is the one first made");
  const s5 = switchRatio(s4.deck, s4.variants, "16:9");
  assert.deepEqual(s5.deck, s2.deck);
});

test("variants: adding a slide applies to every remembered version and keeps going back lossless", () => {
  const d = start();
  const away = switchRatio(d, {}, "16:9");
  const added = addSlideEverywhere(away.deck, away.variants);
  assert.ok(added);
  assert.equal(added.deck.slides.length, 2);
  assert.equal(added.index, 1);
  const back = switchRatio(added.deck, added.variants, "1:1");
  assert.equal(back.deck.slides.length, 2);
  assert.deepEqual(back.deck.slides[0], d.slides[0], "the first slide came back exactly");
  assert.deepEqual(back.deck.slides[1].elements, []);
  assert.ok(parseDeck(back.deck).ok);
});

test("variants: removing a slide applies to every remembered version", () => {
  const d = start();
  const a1 = addSlideEverywhere(d, {})!;
  const away = switchRatio(a1.deck, a1.variants, "9:16");
  const removed = removeSlideEverywhere(away.deck, away.variants, 0);
  assert.ok(removed);
  assert.equal(removed.deck.slides.length, 1);
  assert.equal(removed.deck.slides[0].elements.length, 0, "the template slide was the one removed");
  const back = switchRatio(removed.deck, removed.variants, "1:1");
  assert.equal(back.deck.slides.length, 1);
  assert.equal(back.deck.slides[0].elements.length, 0);
});

test("variants: every remembered version always has as many slides as the deck", () => {
  let state: { deck: Deck; variants: Variants } = { deck: start(), variants: {} };
  const ops: ((s: typeof state) => typeof state)[] = [
    (s) => switchRatio(s.deck, s.variants, "9:16"),
    (s) => addSlideEverywhere(s.deck, s.variants) ?? s,
    (s) => switchRatio(s.deck, s.variants, "16:9"),
    (s) => addSlideEverywhere(s.deck, s.variants) ?? s,
    (s) => removeSlideEverywhere(s.deck, s.variants, 0) ?? s,
    (s) => switchRatio(s.deck, s.variants, "1:1"),
    (s) => addSlideEverywhere(s.deck, s.variants) ?? s,
    (s) => removeSlideEverywhere(s.deck, s.variants, 1) ?? s,
  ];
  for (const op of ops) {
    state = op(state);
    for (const v of Object.values(state.variants)) assert.equal(v.slides.length, state.deck.slides.length);
    assert.ok(parseDeck(state.deck).ok);
  }
});

test("variants: nothing is changed in place", () => {
  const d = start();
  const v: Variants = {};
  const before = JSON.stringify([d, v]);
  const r = switchRatio(d, v, "16:9");
  addSlideEverywhere(r.deck, r.variants);
  removeSlideEverywhere(addSlideEverywhere(r.deck, r.variants)!.deck, r.variants, 0);
  assert.equal(JSON.stringify([d, v]), before);
});

test("variants: the maximum and minimum slide counts are respected", () => {
  let s: { deck: Deck; variants: Variants } = { deck: start(), variants: {} };
  for (let i = 0; i < 4; i++) s = addSlideEverywhere(s.deck, s.variants)!;
  assert.equal(s.deck.slides.length, 5);
  assert.equal(addSlideEverywhere(s.deck, s.variants), null);
  const one = { deck: start(), variants: {} as Variants };
  assert.equal(removeSlideEverywhere(one.deck, one.variants, 0), null);
});
