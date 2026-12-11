import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMITS } from "./config.ts";
import { emptyDeck, mediaRefs, parseDeck, parseDeckJson } from "./validate.ts";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const box = (id: string) => ({ id, x: 0.1, y: 0.2, w: 0.3, h: 0.4, rotation: 15 });
const text = (id: string, t = "Happy birthday!") => ({ ...box(id), type: "text", text: t, font: "pacifico", size: 0.08, color: "#FF0000", bold: true, italic: false, align: "center" });
const shape = (id: string, kind = "heart") => ({ ...box(id), type: "shape", shape: kind, fill: "#ff00aa", stroke: null, strokeWidth: 0 });
const emoji = (id: string, e = "🎉") => ({ ...box(id), type: "emoji", emoji: e });
const draw = (id: string) => ({ ...box(id), type: "draw", strokes: [{ color: "#000000", width: 0.02, points: [0, 0, 0.5, 0.5, 1, 1] }] });
const image = (id: string, mediaId = U1) => ({ ...box(id), type: "image", mediaId });
const video = (id: string, mediaId = U2) => ({ ...box(id), type: "video", mediaId });
const slide = (elements: unknown[] = []) => ({ background: { kind: "solid", color: "#ffffff" }, elements });
const deck = (slides: unknown[] = [slide()], ratio = "1:1") => ({ v: 1, ratio, slides });

function bad(input: unknown, pattern?: RegExp) {
  const r = parseDeck(input);
  assert.equal(r.ok, false, "expected the deck to be rejected");
  if (!r.ok && pattern) assert.match(r.error, pattern);
}

test("deck: the empty deck is valid and is one blank square slide", () => {
  const d = emptyDeck();
  assert.equal(d.slides.length, 1);
  assert.equal(d.ratio, "1:1");
  const r = parseDeck(d);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.value, d);
});

test("deck: every element type and both backgrounds are accepted", () => {
  const input = deck([
    { background: { kind: "gradient", from: "#FF0000", to: "#0000ff", angle: 45 }, elements: [text("t1"), shape("s1"), emoji("e1"), draw("d1"), image("i1"), video("v1")] },
    slide(),
  ]);
  const r = parseDeck(input);
  assert.ok(r.ok, r.ok ? "" : r.error);
  if (r.ok) {
    assert.equal(r.value.slides[0].elements.length, 6);
    assert.deepEqual(r.value.slides[0].background, { kind: "gradient", from: "#ff0000", to: "#0000ff", angle: 45 });
  }
});

test("deck: all three slide shapes are accepted, others are not", () => {
  for (const ratio of ["1:1", "9:16", "16:9"]) assert.ok(parseDeck(deck([slide()], ratio)).ok, ratio);
  for (const ratio of ["4:3", "", "1x1", 1, null]) bad(deck([slide()], ratio as string));
});

test("deck: the result is a clean copy - colors lowercased, numbers rounded, input untouched", () => {
  const input = deck([slide([text("t1")])]) as { slides: { elements: Record<string, unknown>[] }[] };
  input.slides[0].elements[0].x = 0.123456789;
  const before = JSON.stringify(input);
  const r = parseDeck(input);
  assert.ok(r.ok);
  assert.equal(JSON.stringify(input), before, "input was mutated");
  if (r.ok) {
    const el = r.value.slides[0].elements[0];
    assert.equal(el.x, 0.12346);
    assert.equal(el.type === "text" && el.color, "#ff0000");
    assert.notEqual(r.value.slides[0].elements[0], input.slides[0].elements[0]);
  }
});

test("deck: parsing is idempotent (parse of a parsed deck gives the same deck)", () => {
  const first = parseDeck(deck([slide([text("t1"), { ...shape("s1", "arrow"), fill: null, stroke: "#112233", strokeWidth: 0.01 }, emoji("e1"), draw("d1")])]));
  assert.ok(first.ok, first.ok ? "" : first.error);
  assert.ok(first.ok);
  if (first.ok) {
    const again = parseDeck(JSON.parse(JSON.stringify(first.value)));
    assert.ok(again.ok);
    if (again.ok) assert.deepEqual(again.value, first.value);
  }
});

test("deck: the slide count is 1 to 5", () => {
  bad(deck([]), /at least one slide/);
  assert.ok(parseDeck(deck(Array.from({ length: LIMITS.slides }, () => slide()))).ok);
  bad(deck(Array.from({ length: LIMITS.slides + 1 }, () => slide())), /at most 5 slides/);
});

test("deck: elements per slide are capped at 20", () => {
  const make = (n: number) => deck([slide(Array.from({ length: n }, (_, i) => shape(`s${i}`)))]);
  assert.ok(parseDeck(make(LIMITS.elementsPerSlide)).ok);
  bad(make(LIMITS.elementsPerSlide + 1), /at most 20 elements/);
});

test("deck: text box length is counted in characters, not bytes", () => {
  assert.ok(parseDeck(deck([slide([text("t1", "a".repeat(LIMITS.textCharsPerBox))])])).ok);
  bad(deck([slide([text("t1", "a".repeat(LIMITS.textCharsPerBox + 1))])]), /too long/);
  // 500 emoji = 500 characters but 1000+ UTF-16 units: still allowed
  assert.ok(parseDeck(deck([slide([text("t1", "😀".repeat(LIMITS.textCharsPerBox))])])).ok);
  bad(deck([slide([text("t1", "😀".repeat(LIMITS.textCharsPerBox + 1))])]), /too long/);
});

test("deck: total text over the whole surprise is capped at 5000", () => {
  const full = "a".repeat(LIMITS.textCharsPerBox);
  const slideWith = (n: number, prefix: string) => slide(Array.from({ length: n }, (_, i) => text(`${prefix}${i}`, full)));
  // 10 boxes of 500 = 5000 -> allowed (two slides of 5)
  assert.ok(parseDeck(deck([slideWith(5, "a"), slideWith(5, "b")])).ok);
  bad(deck([slideWith(5, "a"), slideWith(6, "b")]), /too much text/);
});

test("deck: empty or whitespace-only text boxes are rejected", () => {
  bad(deck([slide([text("t1", "")])]), /empty/);
  bad(deck([slide([text("t1", "  \n ")])]), /empty/);
});

test("deck: control characters, bidi overrides and lone surrogates in text are rejected; newlines are kept", () => {
  bad(deck([slide([text("t1", "hi\u0000there")])]), /not allowed/);
  bad(deck([slide([text("t1", "hi\u001Bthere")])]), /not allowed/);
  bad(deck([slide([text("t1", "gpj.‮txt")])]), /not allowed/);
  bad(deck([slide([text("t1", "bad\uD800end")])]), /not allowed/);
  const r = parseDeck(deck([slide([text("t1", "line one\r\nline two\nline three")])]));
  assert.ok(r.ok);
  if (r.ok && r.value.slides[0].elements[0].type === "text") assert.equal(r.value.slides[0].elements[0].text, "line one\nline two\nline three");
});

test("deck: html in text is just text (stored as given, never interpreted)", () => {
  const evil = `<img src=x onerror=alert(1)><script>alert(2)</script>`;
  const r = parseDeck(deck([slide([text("t1", evil)])]));
  assert.ok(r.ok);
  if (r.ok && r.value.slides[0].elements[0].type === "text") assert.equal(r.value.slides[0].elements[0].text, evil);
});

test("deck: colors must be #rrggbb", () => {
  for (const c of ["red", "#fff", "#ggg000", "#ff0000ff", "rgb(0,0,0)", "url(x)", "", 5, null]) {
    bad(deck([slide([{ ...text("t1"), color: c }])]));
    bad(deck([{ background: { kind: "solid", color: c }, elements: [] }]));
  }
});

test("deck: fonts and alignments come from the fixed lists", () => {
  for (const f of ["poppins", "playfair", "pacifico", "caveat", "bebas", "merriweather"]) assert.ok(parseDeck(deck([slide([{ ...text("t1"), font: f }])])).ok, f);
  bad(deck([slide([{ ...text("t1"), font: "Comic Sans" }])]));
  bad(deck([slide([{ ...text("t1"), font: "expression(alert(1))" }])]));
  bad(deck([slide([{ ...text("t1"), align: "justify" }])]));
  bad(deck([slide([{ ...text("t1"), bold: "yes" }])]));
});

test("deck: geometry must be finite numbers inside sane bounds", () => {
  for (const [k, v] of [["x", NaN], ["x", Infinity], ["y", -5], ["w", 0], ["w", 3], ["h", -1], ["rotation", 1000], ["x", "0.1"], ["y", null]] as const) {
    bad(deck([slide([{ ...shape("s1"), [k]: v }])]));
  }
  bad(deck([slide([{ ...text("t1"), size: 0 }])]));
  bad(deck([slide([{ ...text("t1"), size: 0.9 }])]));
  // JSON cannot carry NaN, but a JS object can: JSON text with null is also refused
  bad(JSON.parse(`{"v":1,"ratio":"1:1","slides":[{"background":{"kind":"solid","color":"#ffffff"},"elements":[{"id":"a","type":"shape","x":null,"y":0,"w":0.5,"h":0.5,"rotation":0,"shape":"rect","fill":null,"stroke":"#000000","strokeWidth":0.01}]}]}`));
});

test("deck: all seven shapes work; lines and arrows must have a visible border", () => {
  for (const k of ["rect", "circle", "triangle", "heart", "star"]) assert.ok(parseDeck(deck([slide([shape("s1", k)])])).ok, k);
  for (const k of ["line", "arrow"]) {
    assert.ok(parseDeck(deck([slide([{ ...shape("s1", k), fill: null, stroke: "#000000", strokeWidth: 0.01 }])])).ok, k);
    bad(deck([slide([{ ...shape("s1", k), fill: "#ff0000", stroke: null, strokeWidth: 0 }])]), /visible border/);
    bad(deck([slide([{ ...shape("s1", k), stroke: "#000000", strokeWidth: 0 }])]), /visible border/);
  }
  bad(deck([slide([shape("s1", "pentagon")])]));
  bad(deck([slide([{ ...shape("s1"), fill: "pink" }])]));
  bad(deck([slide([{ ...shape("s1"), strokeWidth: 0.5 }])]));
});

test("deck: an emoji element holds exactly one emoji", () => {
  for (const e of ["🎉", "❤️", "👨‍👩‍👧", "🇮🇳", "👍🏽"]) assert.ok(parseDeck(deck([slide([emoji("e1", e)])])).ok, e);
  for (const e of ["", "a", "ab", "🎉🎉", "<b>", "🎉a", "😀 ", 5, null]) bad(deck([slide([emoji("e1", e as string)])]));
});

test("deck: drawings are limited in strokes, points per stroke and total points", () => {
  const stroke = (pts: number) => ({ color: "#000000", width: 0.02, points: Array.from({ length: pts * 2 }, (_, i) => (i % 7) / 10) });
  const drawing = (id: string, strokes: unknown[]) => ({ ...box(id), type: "draw", strokes });
  assert.ok(parseDeck(deck([slide([drawing("d1", [stroke(LIMITS.pointsPerStroke)])])])).ok);
  bad(deck([slide([drawing("d1", [stroke(LIMITS.pointsPerStroke + 1)])])]), /at most 500 points/);
  assert.ok(parseDeck(deck([slide([drawing("d1", Array.from({ length: LIMITS.strokesPerDrawing }, () => stroke(2)))])])).ok);
  bad(deck([slide([drawing("d1", Array.from({ length: LIMITS.strokesPerDrawing + 1 }, () => stroke(2)))])]), /at most 50 strokes/);
  bad(deck([slide([drawing("d1", [])])]), /empty/);
  // total points: exactly 20000 (40 strokes x 500 points) is allowed, 20500 is not
  const heavy = (prefix: string, strokes: number) => slide(Array.from({ length: Math.ceil(strokes / 50) }, (_, i) => drawing(`${prefix}${i}`, Array.from({ length: Math.min(50, strokes - i * 50) }, () => stroke(500)))));
  const atCap = parseDeck(deck([heavy("a", 40)]));
  assert.ok(atCap.ok, atCap.ok ? "" : atCap.error);
  bad(deck([heavy("a", 41)]), /too detailed/);
  // bad stroke shapes
  bad(deck([slide([drawing("d1", [{ color: "#000000", width: 0.02, points: [0, 0, 1] }])])]), /points/);
  bad(deck([slide([drawing("d1", [{ color: "#000000", width: 0.02, points: [] }])])]), /points/);
  bad(deck([slide([drawing("d1", [{ color: "#000000", width: 0.02, points: [0, 0, 2, 0] }])])]), /points/);
  bad(deck([slide([drawing("d1", [{ color: "#000000", width: 5, points: [0, 0, 1, 1] }])])]), /stroke/);
});

test("deck: images are limited to 5 and videos to 2, counting distinct files; the same file can be reused", () => {
  const imgs = (n: number) => Array.from({ length: n }, (_, i) => image(`i${i}`, uuid(i + 1)));
  const vids = (n: number) => Array.from({ length: n }, (_, i) => video(`v${i}`, uuid(100 + i)));
  assert.ok(parseDeck(deck([slide([...imgs(5), ...vids(2)])])).ok);
  bad(deck([slide(imgs(6))]), /at most 5 images/);
  bad(deck([slide(vids(3))]), /at most 2 videos/);
  // one image used on three elements is one image
  assert.ok(parseDeck(deck([slide([image("a", U1), image("b", U1), image("c", U1)])])).ok);
  // across slides
  bad(deck([slide(imgs(3)), slide(Array.from({ length: 3 }, (_, i) => image(`j${i}`, uuid(50 + i))))]), /at most 5 images/);
});

test("deck: file references must be well-formed ids", () => {
  const UPPER = "ABCDEF12-1111-4111-8111-111111111111";
  assert.ok(parseDeck(deck([slide([image("ok", UPPER.toLowerCase())])])).ok);
  for (const m of ["", "abc", "../../etc/passwd", "11111111-1111-4111-8111-11111111111", "11111111-1111-4111-8111-1111111111111", UPPER, 5, null]) {
    bad(deck([slide([image("i1", m as string)])]));
    bad(deck([slide([video("v1", m as string)])]));
  }
});

test("deck: mediaRefs lists each distinct file once, split by kind", () => {
  const r = parseDeck(deck([slide([image("a", U1), image("b", U1), video("c", U2)]), slide([image("d", uuid(7))])]));
  assert.ok(r.ok);
  if (r.ok) {
    const refs = mediaRefs(r.value);
    assert.deepEqual(refs.imageIds.sort(), [U1, uuid(7)].sort());
    assert.deepEqual(refs.videoIds, [U2]);
  }
  assert.deepEqual(mediaRefs(emptyDeck()), { imageIds: [], videoIds: [] });
});

test("deck: element ids must be safe and unique across the whole deck", () => {
  bad(deck([slide([shape("a"), shape("a")])]), /duplicate/);
  bad(deck([slide([shape("a")]), slide([shape("a")])]), /duplicate/);
  for (const id of ["", "a b", "<x>", "a".repeat(37), "../x", 5, null]) bad(deck([slide([{ ...shape("x"), id }])]));
});

test("deck: unknown or missing fields are rejected at every level", () => {
  const good = deck([slide([text("t1")])]);
  const clone = () => JSON.parse(JSON.stringify(good));
  let d = clone(); d.extra = 1; bad(d);
  d = clone(); delete d.ratio; bad(d);
  d = clone(); d.slides[0].extra = 1; bad(d);
  d = clone(); d.slides[0].background.extra = 1; bad(d);
  d = clone(); d.slides[0].elements[0].extra = 1; bad(d);
  d = clone(); delete d.slides[0].elements[0].font; bad(d);
  d = clone(); d.slides[0].elements[0].type = "script"; bad(d, /unknown element type/);
  d = clone(); d.slides[0].elements[0].type = "toString"; bad(d, /unknown element type/);
  d = clone(); d.slides[0].elements[0].type = "__proto__"; bad(d, /unknown element type/);
  d = clone(); d.v = 2; bad(d);
  d = clone(); d.slides[0].background = { kind: "video", mediaId: U1 }; bad(d);
  // a shape element carrying text fields is not a shape
  bad(deck([slide([{ ...shape("s1"), text: "hi" }])]));
});

test("deck: wrong top-level types are rejected", () => {
  for (const v of [null, undefined, 5, "deck", [], true, () => 1]) bad(v);
  bad({ v: 1, ratio: "1:1", slides: "x" });
  bad({ v: 1, ratio: "1:1", slides: [null] });
  bad({ v: 1, ratio: "1:1", slides: [slide([5])] });
  bad({ v: 1, ratio: "1:1", slides: [slide([null])] });
});

test("deck: __proto__ and constructor keys in JSON cannot sneak through", () => {
  const r1 = parseDeckJson(`{"v":1,"ratio":"1:1","slides":[{"background":{"kind":"solid","color":"#ffffff"},"elements":[]}],"__proto__":{"polluted":true}}`);
  assert.equal(r1.ok, false);
  const r2 = parseDeckJson(`{"v":1,"ratio":"1:1","slides":[{"background":{"kind":"solid","color":"#ffffff"},"elements":[]}],"constructor":{"x":1}}`);
  assert.equal(r2.ok, false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("deck: parseDeckJson accepts a good document and refuses junk and oversize input", () => {
  const good = parseDeckJson(JSON.stringify(deck([slide([text("t1")])])));
  assert.ok(good.ok);
  for (const j of ["", "{", "null", "[]", "5", "{}", undefined, null, 5, {}]) assert.equal(parseDeckJson(j as string).ok, false);
  const huge = " ".repeat(LIMITS.documentBytes * 2 + 1);
  const r = parseDeckJson(huge);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /too large/);
});

test("deck: a document over 256 KB is rejected even when every count limit is respected", () => {
  // exactly 20000 points (the allowed maximum) written with long numbers is more than 256 KB
  const long = (i: number) => 0.1234 + (i % 8) / 10000;
  const stroke = { color: "#000000", width: 0.02, points: Array.from({ length: 1000 }, (_, i) => long(i)) };
  const drawing = (id: string) => ({ ...box(id), type: "draw", strokes: Array.from({ length: 40 }, () => stroke) });
  const r = parseDeck(deck([slide([drawing("d0")])]));
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /too large/);
});

test("deck: a maximal legal deck fits inside the size limit", () => {
  const slides = Array.from({ length: LIMITS.slides }, (_, s) =>
    slide(Array.from({ length: LIMITS.elementsPerSlide }, (_, i) => (i % 2 === 0 ? text(`s${s}t${i}`, "x".repeat(50)) : { ...draw(`s${s}d${i}`), strokes: Array.from({ length: 10 }, () => ({ color: "#123456", width: 0.01, points: Array.from({ length: 80 }, (_, k) => ((k * 37) % 100) / 100) })) }))),
  );
  const r = parseDeck(deck(slides));
  assert.ok(r.ok, r.ok ? "" : r.error);
  if (r.ok) assert.ok(new TextEncoder().encode(JSON.stringify(r.value)).length < LIMITS.documentBytes);
});

