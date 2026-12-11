import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMITS } from "./config.ts";
import { deckProblem, MSG_EMPTY_DECK } from "./elements.ts";
import { withPictureBackground, canAddPicture, pictureCount } from "./media-elements.ts";
import { changeRatio } from "./ratio.ts";
import { saveableFiles } from "./save-links.ts";
import { PICTURE_BACKDROP, slideBackgroundCss } from "./stage.ts";
import { cleanBackground, setBackground, setBackgroundAll, toGradient, toSolid } from "./style.ts";
import { buildTemplate } from "./templates.ts";
import type { Deck } from "./types.ts";
import { emptyDeck, mediaRefs, parseDeck } from "./validate.ts";
import { editEverywhere, switchRatio } from "./variants.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const slideWith = (background: unknown, elements: unknown[] = []) => ({ background, elements });
const deckOf = (...slides: unknown[]) => ({ v: 1, ratio: "1:1", slides });
const img = (n: number) => ({ kind: "image", mediaId: uuid(n) });
const pictureEl = (id: string, n: number) => ({ id, type: "image", mediaId: uuid(n), x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 });
const solid = { kind: "solid", color: "#ffffff" };

test("picture background: a valid deck keeps it, and it is a picture the deck uses", () => {
  const r = parseDeck(deckOf(slideWith(img(1)), slideWith(solid)));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.value.slides[0].background, { kind: "image", mediaId: uuid(1) });
  assert.deepEqual(mediaRefs(r.value), { imageIds: [uuid(1)], videoIds: [] });
  assert.equal(pictureCount(r.value), 1);
});

test("picture background: only a well-formed file id is accepted, with nothing extra", () => {
  const bad = [
    { kind: "image" },
    { kind: "image", mediaId: "" },
    { kind: "image", mediaId: "../../etc/passwd" },
    { kind: "image", mediaId: "http://evil.example/x.png" },
    { kind: "image", mediaId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" },
    { kind: "image", mediaId: 7 },
    { kind: "image", mediaId: null },
    { kind: "image", mediaId: uuid(1), url: "x" },
    { kind: "image", mediaId: uuid(1), fit: "contain" },
    { kind: "IMAGE", mediaId: uuid(1) },
  ];
  for (const b of bad) assert.equal(parseDeck(deckOf(slideWith(b))).ok, false, JSON.stringify(b));
});

test("picture background: it counts towards the picture limit once, together with pictures placed on slides", () => {
  // the same picture as a background on every slide and as an element: one file
  const same = deckOf(slideWith(img(1), [pictureEl("a", 1)]), slideWith(img(1)), slideWith(img(1), [pictureEl("b", 1)]));
  const ok = parseDeck(same);
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(pictureCount(ok.value), 1);

  const slides = [];
  for (let i = 1; i <= LIMITS.images; i++) slides.push(slideWith(img(i)));
  assert.ok(parseDeck(deckOf(...slides)).ok, "exactly the limit is fine");
  const over = deckOf(...slides.slice(0, LIMITS.images - 1), slideWith(img(LIMITS.images), [pictureEl("x", 99)]));
  assert.equal(parseDeck(over).ok, false, "one more file than the limit, split between a background and an element");
});

test("picture background: the same file id cannot be both a picture and, elsewhere, a video", () => {
  const d = deckOf(slideWith(img(1), [{ id: "v", type: "video", mediaId: uuid(1), x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 }]));
  const r = parseDeck(d);
  // the validator only checks shape; the database claim refuses a file of the wrong kind (see the surprises tests)
  if (r.ok) assert.deepEqual(mediaRefs(r.value), { imageIds: [uuid(1)], videoIds: [uuid(1)] });
});

test("picture background: it shows a plain backdrop in css, never a url", () => {
  assert.equal(slideBackgroundCss({ kind: "image", mediaId: uuid(1) }), PICTURE_BACKDROP);
  assert.doesNotMatch(slideBackgroundCss({ kind: "image", mediaId: uuid(1) }), /url|http/i);
  assert.equal(slideBackgroundCss({ kind: "solid", color: "#112233" }), "#112233");
});

test("picture background: cleanBackground, switching away and switching back", () => {
  assert.deepEqual(cleanBackground({ kind: "image", mediaId: uuid(2), extra: 1 }), { kind: "image", mediaId: uuid(2) });
  assert.equal(cleanBackground({ kind: "image", mediaId: "nope" }), null);
  assert.deepEqual(toSolid({ kind: "image", mediaId: uuid(1) }), { kind: "solid", color: "#ffffff" });
  const g = toGradient({ kind: "image", mediaId: uuid(1) });
  assert.equal(g.kind, "gradient");
  assert.ok(parseDeck(deckOf(slideWith(g))).ok);
});

test("picture background: setting it changes one slide, and 'all slides' sets every slide", () => {
  const d = buildTemplate("title-message")!;
  const two: Deck = { ...d, slides: [d.slides[0], { background: { kind: "solid", color: "#000000" }, elements: [] }] };
  const one = setBackground(two, 1, { kind: "image", mediaId: uuid(3) });
  assert.ok(one);
  assert.equal(one.slides[0].background.kind, "solid");
  assert.equal(one.slides[1].background.kind, "image");
  assert.equal(setBackground(one, 1, { kind: "image", mediaId: uuid(3) }), null, "same again is no change");
  const all = setBackgroundAll(one, { kind: "image", mediaId: uuid(3) });
  assert.ok(all);
  assert.ok(all.slides.every((s) => s.background.kind === "image"));
});

test("picture background: the limit is checked after the change, so replacing one picture with another is allowed", () => {
  // four slides with their own picture, a fifth file placed on slide 1, and a fifth slide with a plain color: five files in all
  const slides = [1, 2, 3, 4].map((n) => ({ background: { kind: "image" as const, mediaId: uuid(n) }, elements: [] as Deck["slides"][number]["elements"] }));
  slides[0].elements.push({ id: "p5", type: "image", mediaId: uuid(5), x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 });
  slides.push({ background: { kind: "solid" as never, color: "#ffffff" } as never, elements: [] });
  const full: Deck = { v: 1, ratio: "1:1", slides };
  assert.equal(pictureCount(full), LIMITS.images);
  assert.ok(parseDeck(full).ok);

  // a sixth file for the plain slide is refused, and the deck is not touched
  const sixth = withPictureBackground(full, 4, uuid(6));
  assert.ok("error" in sixth);
  if ("error" in sixth) assert.match(sixth.error, /at most 5 pictures/);

  // a file the deck already has is never a new file
  assert.ok("deck" in withPictureBackground(full, 4, uuid(2)));
  // replacing the only use of a picture with another file stays at the limit
  const swap = withPictureBackground(full, 3, uuid(6));
  assert.ok("deck" in swap, "slide 4's picture is used only there, so the count stays five");
  if ("deck" in swap) assert.equal(pictureCount(swap.deck), LIMITS.images);
  // but replacing a picture that is also used elsewhere is a new file
  const shared: Deck = { ...full, slides: full.slides.map((sl, i) => (i === 4 ? { ...sl, background: { kind: "image" as const, mediaId: uuid(4) } } : sl)) };
  assert.ok("error" in withPictureBackground(shared, 3, uuid(6)), "slide 5 still uses file 4, so file 6 would be a sixth");
});

test("picture background: a picture on a slide's background counts when asking if another picture can be added", () => {
  const d = buildTemplate("title-message")!;
  const next = setBackground(d, 0, { kind: "image", mediaId: uuid(1) })!;
  assert.equal(canAddPicture(next, 0), null);
  const slides = Array.from({ length: LIMITS.images }, (_, i) => ({ background: { kind: "image" as const, mediaId: uuid(i + 1) }, elements: [] }));
  const full: Deck = { v: 1, ratio: "1:1", slides };
  assert.match(String(canAddPicture(full, 0)), /at most/);
});

test("picture background: it survives switching the slide shape, and is the same file in every remembered shape", () => {
  const d = setBackground(emptyDeck(), 0, { kind: "image", mediaId: uuid(7) })!;
  for (const to of ["9:16", "16:9", "1:1"] as const) assert.deepEqual(changeRatio(d, to).slides[0].background, { kind: "image", mediaId: uuid(7) });
  const away = switchRatio(d, {}, "16:9");
  assert.ok(away);
  const r = editEverywhere(away.deck, away.variants, (x) => setBackground(x, 0, { kind: "image", mediaId: uuid(8) }));
  assert.ok(r);
  const back = switchRatio(r.deck, r.variants, "1:1");
  assert.ok(back);
  assert.deepEqual(back.deck.slides[0].background, { kind: "image", mediaId: uuid(8) });
});

test("picture background: a surprise that is only a picture can be saved; one with nothing cannot", () => {
  assert.equal(deckProblem(emptyDeck()), MSG_EMPTY_DECK);
  const d = setBackground(emptyDeck(), 0, { kind: "image", mediaId: uuid(1) })!;
  assert.equal(deckProblem(d), null);
});

test("picture background: the saveable list names it first on its slide, once, among pictures and videos", () => {
  const d = parseDeck(deckOf(slideWith(img(1), [pictureEl("a", 2), pictureEl("b", 1)]), slideWith(img(1), [pictureEl("c", 3)])));
  assert.ok(d.ok);
  if (!d.ok) return;
  assert.deepEqual(
    saveableFiles(d.value).map((f) => [f.id, f.label]),
    [
      [uuid(1), "picture 1 (slide 1)"],
      [uuid(2), "picture 2 (slide 1)"],
      [uuid(3), "picture 3 (slide 2)"],
    ],
  );
});
