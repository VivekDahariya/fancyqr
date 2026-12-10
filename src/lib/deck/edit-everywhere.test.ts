import { test } from "node:test";
import assert from "node:assert/strict";
import { RATIOS } from "./config.ts";
import { addSlide } from "./edit.ts";
import { addElement, moveLayer, newTextElement, removeElement, setText } from "./elements.ts";
import { changeRatio, elementToRatio } from "./ratio.ts";
import { buildTemplate } from "./templates.ts";
import type { Deck } from "./types.ts";
import { parseDeck } from "./validate.ts";
import { editEverywhere, switchRatio, type Variants } from "./variants.ts";

const start = () => buildTemplate("title-message")!;
const textsOf = (d: Deck) => d.slides[0].elements.map((e) => (e.type === "text" ? e.text : e.type));
const idsOf = (d: Deck) => d.slides[0].elements.map((e) => e.id);

test("elementToRatio: gives exactly what changeRatio gives for the same element", () => {
  for (const from of RATIOS) {
    for (const to of RATIOS) {
      const d = { ...start(), ratio: from } as Deck;
      const whole = changeRatio(d, to);
      d.slides[0].elements.forEach((el, i) => {
        assert.deepEqual(elementToRatio(el, from, to), whole.slides[0].elements[i], `${from} -> ${to}`);
      });
    }
  }
});

test("elementToRatio: the same shape returns the same element, and nothing is changed in place", () => {
  const el = start().slides[0].elements[0];
  assert.equal(elementToRatio(el, "1:1", "1:1"), el);
  const before = JSON.stringify(el);
  elementToRatio(el, "1:1", "16:9");
  assert.equal(JSON.stringify(el), before);
});

test("editEverywhere: the same edit lands in the deck and in every remembered shape", () => {
  const d = start();
  const away = switchRatio(d, {}, "16:9");
  const id = d.slides[0].elements[0].id;
  const r = editEverywhere(away.deck, away.variants, (x) => setText(x, 0, id, "Hello"));
  assert.ok(r);
  assert.equal(textsOf(r.deck)[0], "Hello");
  assert.equal(textsOf(r.variants["1:1"]!)[0], "Hello");
  const back = switchRatio(r.deck, r.variants, "1:1");
  assert.equal(textsOf(back.deck)[0], "Hello");
  assert.deepEqual(back.deck.slides[0].elements[0], { ...d.slides[0].elements[0], text: "Hello" }, "everything but the text is as it was");
});

test("editEverywhere: an edit that is not allowed changes nothing and returns null", () => {
  const away = switchRatio(start(), {}, "9:16");
  assert.equal(editEverywhere(away.deck, away.variants, (x) => removeElement(x, 0, "nope")), null);
  assert.equal(editEverywhere(away.deck, away.variants, (x) => setText(x, 0, "nope", "x")), null);
});

test("editEverywhere: adding a text box maps it into every remembered shape and going back is exact", () => {
  const d = start();
  const away = switchRatio(d, {}, "16:9");
  const el = newTextElement("16:9");
  const r = editEverywhere(away.deck, away.variants, (x) => addElement(x, 0, x.ratio === away.deck.ratio ? el : elementToRatio(el, away.deck.ratio, x.ratio)));
  assert.ok(r);
  assert.equal(r.deck.slides[0].elements.length, 3);
  assert.equal(r.variants["1:1"]!.slides[0].elements.length, 3);
  assert.equal(r.variants["1:1"]!.slides[0].elements[2].id, el.id);
  const back = switchRatio(r.deck, r.variants, "1:1");
  assert.deepEqual(back.deck.slides[0].elements.slice(0, 2), d.slides[0].elements, "the template's own elements came back exactly");
  assert.ok(parseDeck(back.deck).ok);
  assert.ok(parseDeck(r.deck).ok);
  const centre = (e: Deck["slides"][0]["elements"][0]) => [e.x + e.w / 2, e.y + e.h / 2];
  assert.deepEqual(centre(back.deck.slides[0].elements[2]).map((n) => Math.round(n * 1e3)), [500, 500], "still centred in the other shape");
});

test("editEverywhere: removing and re-layering apply to every remembered shape", () => {
  const away = switchRatio(start(), {}, "9:16");
  const [a, b] = idsOf(away.deck);
  const swapped = editEverywhere(away.deck, away.variants, (x) => moveLayer(x, 0, a, "front"))!;
  assert.deepEqual(idsOf(swapped.deck), [b, a]);
  assert.deepEqual(idsOf(swapped.variants["1:1"]!), [b, a]);
  const removed = editEverywhere(swapped.deck, swapped.variants, (x) => removeElement(x, 0, b))!;
  assert.deepEqual(idsOf(removed.deck), [a]);
  assert.deepEqual(idsOf(removed.variants["1:1"]!), [a]);
});

test("editEverywhere: a remembered shape the edit does not fit is forgotten, not left out of step", () => {
  const away = switchRatio(start(), {}, "16:9");
  const stale: Variants = { ...away.variants, "9:16": { ...start(), ratio: "9:16" } as Deck };
  const id = away.deck.slides[0].elements[0].id;
  const r = editEverywhere(away.deck, stale, (x) => setText(x, 0, id, "Hi"));
  assert.ok(r);
  assert.ok(r.variants["1:1"]);
  assert.equal(r.variants["9:16"], undefined, "that version has different element ids, so the edit could not apply");
});

test("editEverywhere: edits across slides and switches always keep the remembered versions valid", () => {
  let s: { deck: Deck; variants: Variants } = { deck: start(), variants: {} };
  const id = s.deck.slides[0].elements[0].id;
  const ops: ((x: typeof s) => typeof s)[] = [
    (x) => switchRatio(x.deck, x.variants, "9:16"),
    (x) => editEverywhere(x.deck, x.variants, (d) => setText(d, 0, id, "A"))!,
    (x) => switchRatio(x.deck, x.variants, "16:9"),
    (x) => {
      const el = newTextElement(x.deck.ratio);
      return editEverywhere(x.deck, x.variants, (d) => addElement(d, 0, d.ratio === x.deck.ratio ? el : elementToRatio(el, x.deck.ratio, d.ratio)))!;
    },
    (x) => ({ ...x, deck: addSlide(x.deck)!.deck, variants: {} }),
    (x) => switchRatio(x.deck, x.variants, "1:1"),
  ];
  for (const op of ops) {
    s = op(s);
    assert.ok(parseDeck(s.deck).ok);
    for (const v of Object.values(s.variants)) assert.ok(parseDeck(v).ok);
  }
});
