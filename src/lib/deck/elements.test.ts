import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMITS, RATIOS } from "./config.ts";
import {
  DEFAULT_TEXT,
  MSG_EMPTY_DECK,
  addElement,
  canAddText,
  clampText,
  deckProblem,
  elementLabel,
  findElement,
  moveLayer,
  newTextElement,
  removeElement,
  setText,
  textBudget,
  textLength,
  totalTextChars,
} from "./elements.ts";
import { addSlide } from "./edit.ts";
import { buildTemplate } from "./templates.ts";
import type { Deck, DeckElement, TextElement } from "./types.ts";
import { emptyDeck, parseDeck } from "./validate.ts";

const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 };
const emoji = (id: string): DeckElement => ({ id, type: "emoji", emoji: "🎉", ...box });
const text = (id: string, t: string): TextElement => ({ ...newTextElement("1:1"), id, text: t });
const ids = (d: Deck, i = 0) => d.slides[i].elements.map((e) => e.id);

function deckWith(...els: DeckElement[]): Deck {
  const d = emptyDeck();
  d.slides[0].elements = els;
  return d;
}

test("elements: a new text box is valid, centred and one-two lines high in every shape", () => {
  for (const r of RATIOS) {
    const el = newTextElement(r);
    const d = { ...emptyDeck(), ratio: r };
    d.slides[0].elements = [el];
    assert.ok(parseDeck(d).ok, r);
    assert.equal(el.text, DEFAULT_TEXT);
    assert.ok(Math.abs(el.x + el.w / 2 - 0.5) < 1e-4 && Math.abs(el.y + el.h / 2 - 0.5) < 1e-4, `${r} centred`);
    assert.ok(el.y >= 0 && el.y + el.h <= 1);
  }
  assert.notEqual(newTextElement("1:1").id, newTextElement("1:1").id);
});

test("elements: textLength counts characters like the validator, not UTF-16 units", () => {
  assert.equal(textLength("abc"), 3);
  assert.equal(textLength("🎉🎉"), 2);
  assert.equal("🎉🎉".length, 4);
  assert.equal(textLength(""), 0);
});

test("elements: addElement puts the element on top and does not change the input", () => {
  const d = deckWith(emoji("a"));
  const before = JSON.stringify(d);
  const out = addElement(d, 0, emoji("b"));
  assert.ok(out);
  assert.deepEqual(ids(out), ["a", "b"]);
  assert.equal(JSON.stringify(d), before);
  assert.ok(parseDeck(out).ok);
});

test("elements: a slide holds at most 20 elements", () => {
  let d = emptyDeck();
  for (let i = 0; i < LIMITS.elementsPerSlide; i++) {
    const next = addElement(d, 0, emoji(`e${i}`));
    assert.ok(next, `element ${i + 1}`);
    d = next;
  }
  assert.equal(addElement(d, 0, emoji("one-too-many")), null);
  assert.match(canAddText(d, 0) ?? "", /at most 20 elements/);
  const two = addSlide(d)!.deck;
  assert.ok(addElement(two, 1, emoji("fits-on-slide-2")), "another slide has its own room");
  assert.ok(parseDeck(d).ok);
});

test("elements: addElement refuses a repeated id, a missing slide and over-long text", () => {
  const d = deckWith(emoji("a"));
  assert.equal(addElement(d, 0, emoji("a")), null);
  assert.equal(addElement(d, 3, emoji("z")), null);
  assert.equal(addElement(d, -1, emoji("z")), null);
  assert.equal(addElement(d, 0, text("t", "x".repeat(LIMITS.textCharsPerBox + 1))), null);
  assert.ok(addElement(d, 0, text("t", "x".repeat(LIMITS.textCharsPerBox))));
  const two = addSlide(d)!.deck;
  assert.equal(addElement(two, 1, emoji("a")), null, "ids are unique across the whole deck");
});

test("elements: the total text limit applies across slides", () => {
  let d = emptyDeck();
  d = addSlide(d)!.deck;
  const per = LIMITS.textCharsPerBox;
  const boxes = LIMITS.totalTextChars / per;
  for (let i = 0; i < boxes; i++) d = addElement(d, i % 2, text(`t${i}`, "x".repeat(per)))!;
  assert.equal(totalTextChars(d), LIMITS.totalTextChars);
  assert.equal(addElement(d, 0, text("more", "y")), null);
  assert.match(canAddText(d, 0) ?? "", /too much text/);
  assert.ok(parseDeck(d).ok, "exactly at the limit is valid");
});

test("elements: textBudget is the box limit, reduced by what the rest of the surprise uses", () => {
  const d = deckWith(text("a", "hello"));
  assert.equal(textBudget(d, "a"), LIMITS.textCharsPerBox);

  // Nine full boxes (4500) and a box of 100 leave 400 for one more box, but the 100-character box
  // can grow to the full 500 because the others use 4500 and 5000 - 4500 = 500.
  let big = emptyDeck();
  for (let i = 0; i < 9; i++) big = addElement(big, 0, text(`t${i}`, "x".repeat(500)))!;
  big = addElement(big, 0, text("q", "y".repeat(100)))!;
  big = addElement(big, 0, text("p", ""))!;
  assert.equal(totalTextChars(big), 4600);
  assert.equal(textBudget(big, "p"), 400);
  assert.equal(textBudget(big, "q"), 500);
  assert.equal(textBudget(big, "t0"), 500, "the others use 4100, so a full box is still allowed its own 500");
  assert.equal(textBudget(big, "missing"), 0);
  assert.equal(textBudget(deckWith(emoji("e")), "e"), 0, "not a text box");
  assert.ok(setText(big, 0, "p", "z".repeat(400)));
  assert.equal(setText(big, 0, "p", "z".repeat(401)), null);
});

test("elements: setText changes only that box, allows empty, and respects the budgets", () => {
  const d = deckWith(text("a", "one"), text("b", "two"));
  const before = JSON.stringify(d);
  const out = setText(d, 0, "a", "changed");
  assert.ok(out);
  assert.deepEqual(out.slides[0].elements.map((e) => (e.type === "text" ? e.text : "")), ["changed", "two"]);
  assert.equal(JSON.stringify(d), before);
  assert.ok(setText(d, 0, "a", ""), "empty is allowed while typing");
  assert.equal(setText(d, 0, "a", "x".repeat(LIMITS.textCharsPerBox + 1)), null);
  assert.ok(setText(d, 0, "a", "🎉".repeat(LIMITS.textCharsPerBox)), "500 emoji are 500 characters");
  assert.equal(setText(d, 0, "a", "🎉".repeat(LIMITS.textCharsPerBox + 1)), null);
});

test("elements: setText refuses a missing box, a box that is not text, a bad slide and non-strings", () => {
  const d = deckWith(emoji("e"), text("a", "x"));
  assert.equal(setText(d, 0, "e", "hi"), null);
  assert.equal(setText(d, 0, "nope", "hi"), null);
  assert.equal(setText(d, 4, "a", "hi"), null);
  assert.equal(setText(d, 0, "a", 5 as unknown as string), null);
  assert.equal(setText(d, 0, "a", undefined as unknown as string), null);
});

test("elements: removeElement removes exactly one element", () => {
  const d = deckWith(emoji("a"), emoji("b"), emoji("c"));
  assert.deepEqual(ids(removeElement(d, 0, "b")!), ["a", "c"]);
  assert.equal(removeElement(d, 0, "zzz"), null);
  assert.equal(removeElement(d, 2, "a"), null);
  assert.deepEqual(ids(d), ["a", "b", "c"]);
});

test("elements: layer moves change only the order, and stop at the ends", () => {
  const d = deckWith(emoji("a"), emoji("b"), emoji("c"), emoji("d"));
  assert.deepEqual(ids(moveLayer(d, 0, "b", "forward")!), ["a", "c", "b", "d"]);
  assert.deepEqual(ids(moveLayer(d, 0, "c", "backward")!), ["a", "c", "b", "d"]);
  assert.deepEqual(ids(moveLayer(d, 0, "a", "front")!), ["b", "c", "d", "a"]);
  assert.deepEqual(ids(moveLayer(d, 0, "d", "back")!), ["d", "a", "b", "c"]);
  assert.equal(moveLayer(d, 0, "d", "forward"), null, "already on top");
  assert.equal(moveLayer(d, 0, "d", "front"), null);
  assert.equal(moveLayer(d, 0, "a", "backward"), null, "already at the back");
  assert.equal(moveLayer(d, 0, "a", "back"), null);
  assert.equal(moveLayer(d, 0, "zzz", "front"), null);
  assert.equal(moveLayer(d, 0, "a", "sideways" as never), null);
  assert.deepEqual(ids(d), ["a", "b", "c", "d"]);
  for (const m of ["forward", "backward", "front", "back"] as const) {
    const out = moveLayer(d, 0, "b", m);
    assert.ok(out && [...ids(out)].sort().join() === "a,b,c,d", m);
  }
});

test("elements: a layer move on one slide leaves the other slides alone", () => {
  let d = deckWith(emoji("a"), emoji("b"));
  d = addSlide(d)!.deck;
  d = addElement(d, 1, emoji("c"))!;
  d = addElement(d, 1, emoji("d"))!;
  const out = moveLayer(d, 1, "c", "front")!;
  assert.deepEqual(ids(out, 0), ["a", "b"]);
  assert.deepEqual(ids(out, 1), ["d", "c"]);
});

test("elements: findElement and labels", () => {
  const d = deckWith(text("t", "Happy birthday dear friend, many happy returns"), emoji("e"));
  assert.equal(findElement(d, 0, "e")?.type, "emoji");
  assert.equal(findElement(d, 0, "x"), null);
  assert.equal(findElement(d, 1, "e"), null);
  assert.equal(elementLabel(d.slides[0].elements[0]), "Text: Happy birthday dear frie…");
  assert.equal(elementLabel(text("s", "Hi")), "Text: Hi");
  assert.equal(elementLabel(text("s", "")), "Text: (empty)");
  assert.equal(elementLabel(text("s", "   \n  ")), "Text: (empty)");
  assert.equal(elementLabel(text("s", "\n\nsecond line")), "Text: second line");
  assert.equal(elementLabel(d.slides[0].elements[1]), "Emoji 🎉");
});

test("elements: deckProblem says why a deck cannot be saved and is silent for a good one", () => {
  assert.equal(deckProblem(buildTemplate("title-message")!), null);
  assert.equal(deckProblem(emptyDeck()), MSG_EMPTY_DECK);
  assert.match(deckProblem(setText(deckWith(text("a", "x")), 0, "a", "")!) ?? "", /cannot be empty/);
  assert.match(deckProblem(setText(deckWith(text("a", "x")), 0, "a", "   ")!) ?? "", /cannot be empty/);
  assert.match(deckProblem(setText(deckWith(text("a", "x")), 0, "a", "bad\u0007text")!) ?? "", /not allowed/);
  assert.equal(deckProblem(setText(deckWith(text("a", "x")), 0, "a", "line one\nline two")!), null);
  assert.equal(deckProblem(setText(deckWith(text("a", "x")), 0, "a", "<script>alert(1)</script>")!), null, "markup is just text");
});

test("clampText cuts by characters and never splits an emoji", () => {
  assert.equal(clampText("hello", 10), "hello");
  assert.equal(clampText("hello", 3), "hel");
  assert.equal(clampText("a🎉b🎉c", 3), "a🎉b");
  assert.equal(Array.from(clampText("🎉".repeat(600), 500)).length, 500);
  assert.equal(clampText("abc", 0), "");
  assert.equal(clampText("abc", -2), "");
});

test("elements: the text budget is never negative, even for a deck that is already over the total", () => {
  const many = Array.from({ length: 12 }, (_, i) => text(`t${i}`, "a".repeat(LIMITS.textCharsPerBox)));
  const d = deckWith(...many);
  assert.ok(totalTextChars(d) > LIMITS.totalTextChars);
  assert.equal(textBudget(d, "t0"), 0);
  assert.equal(setText(d, 0, "t0", "x"), null);
});

test("elements: setText only works on text boxes", () => {
  const d = deckWith(emoji("a"), text("t", "hi"));
  assert.equal(setText(d, 0, "a", "x"), null);
  assert.equal(setText(d, 0, "a", ""), null);
  assert.equal(setText(d, 0, "nope", "x"), null);
  assert.equal(setText(d, 3, "t", "x"), null);
  const out = setText(d, 0, "t", "bye");
  assert.ok(out);
  assert.equal((out.slides[0].elements[0] as DeckElement).type, "emoji");
  assert.equal((out.slides[0].elements[1] as TextElement).text, "bye");
});
