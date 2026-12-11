import { test } from "node:test";
import assert from "node:assert/strict";
import { saveableFiles } from "./save-links.ts";
import { buildTemplate } from "./templates.ts";
import type { Deck, DeckElement } from "./types.ts";

const uuid = (n: number) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 };
const pic = (id: string, mediaId: string): DeckElement => ({ id, type: "image", mediaId, ...box });
const vid = (id: string, mediaId: string): DeckElement => ({ id, type: "video", mediaId, ...box });
const text = (id: string): DeckElement => ({ id, type: "text", text: "hi", font: "poppins", size: 0.05, color: "#000000", bold: false, italic: false, align: "left", ...box });

function deckOf(...slides: DeckElement[][]): Deck {
  const d = buildTemplate("blank")!;
  return { ...d, slides: slides.map((elements) => ({ background: d.slides[0].background, elements })) };
}

test("save links: nothing to save without files, whatever else is on the slides", () => {
  assert.deepEqual(saveableFiles(deckOf([])), []);
  assert.deepEqual(saveableFiles(deckOf([text("t1")], [{ id: "e1", type: "emoji", emoji: "🎉", ...box }])), []);
});

test("save links: pictures and videos are numbered separately, in the order they appear", () => {
  const d = deckOf([pic("a", uuid(1)), vid("b", uuid(2)), pic("c", uuid(3))]);
  assert.deepEqual(saveableFiles(d), [
    { id: uuid(1), kind: "image", label: "picture 1" },
    { id: uuid(2), kind: "video", label: "video 1" },
    { id: uuid(3), kind: "image", label: "picture 2" },
  ]);
});

test("save links: with several slides each file says which slide it is first on, slide by slide", () => {
  const d = deckOf([text("t"), vid("v1", uuid(5))], [pic("p1", uuid(6)), vid("v2", uuid(7))], [pic("p2", uuid(8))]);
  assert.deepEqual(
    saveableFiles(d).map((f) => f.label),
    ["video 1 (slide 1)", "picture 1 (slide 2)", "video 2 (slide 2)", "picture 2 (slide 3)"],
  );
});

test("save links: a file placed twice is offered once, under the place it first appears", () => {
  const d = deckOf([pic("a", uuid(1))], [pic("b", uuid(1)), pic("c", uuid(2))]);
  assert.deepEqual(saveableFiles(d), [
    { id: uuid(1), kind: "image", label: "picture 1 (slide 1)" },
    { id: uuid(2), kind: "image", label: "picture 2 (slide 2)" },
  ]);
});

test("save links: the list never changes the deck", () => {
  const d = deckOf([pic("a", uuid(1))]);
  const before = JSON.stringify(d);
  saveableFiles(d);
  assert.equal(JSON.stringify(d), before);
});
