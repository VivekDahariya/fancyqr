import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { TRANSITIONS } from "../config.ts";
import { decideGesture, entranceFor, stepIndex, SWIPE_MIN_PX, TAP_BACK_ZONE, TAP_MAX_MOVE_PX, TAP_MAX_MS } from "../stage.ts";
import type { Deck, TextElement } from "../types.ts";
import { buildSurpriseParts, escapeHtml, jsonForScript, rewriteMediaRefs, type SavedClasses, type SavedSurprise } from "./build.ts";
import { deckCodepoints, describeFontFace, embedFontSource, parseUnicodeRange, pickFontUrl, usedFontFamilies, wantFontFace } from "./fonts.ts";
import { PLAYER_LOGIC, PLAYER_SOURCE } from "./player.ts";

// ---------------------------------------------------------------- the player

type Logic = {
  stepIndex: typeof stepIndex;
  entranceFor: typeof entranceFor;
  decideGesture: typeof decideGesture;
};
const logic = new Function(`${PLAYER_LOGIC}; return { stepIndex: stepIndex, entranceFor: entranceFor, decideGesture: decideGesture };`)() as Logic;

test("player: moving between slides is decided exactly as in the viewer", () => {
  for (const count of [1, 2, 5]) for (let i = -1; i <= count; i++) for (const d of ["next", "prev"] as const) assert.equal(logic.stepIndex(i, d, count), stepIndex(i, d, count), `${i}/${count} ${d}`);
  for (const t of [...TRANSITIONS, "other", undefined]) for (const d of ["next", "prev"] as const) assert.equal(logic.entranceFor(t as never, d), entranceFor(t as never, d), `${String(t)} ${d}`);
});

test("player: swipes and taps are decided exactly as in the viewer, including right on every threshold", () => {
  const dxs = [-300, -41, -SWIPE_MIN_PX, -SWIPE_MIN_PX + 1, -TAP_MAX_MOVE_PX - 1, -TAP_MAX_MOVE_PX, 0, TAP_MAX_MOVE_PX, TAP_MAX_MOVE_PX + 1, SWIPE_MIN_PX - 1, SWIPE_MIN_PX, 41, 300];
  const dys = [-80, -TAP_MAX_MOVE_PX - 1, -TAP_MAX_MOVE_PX, 0, TAP_MAX_MOVE_PX, TAP_MAX_MOVE_PX + 1, 26, 27, 60, 80];
  const times = [0, 1, TAP_MAX_MS - 1, TAP_MAX_MS, TAP_MAX_MS + 1, 5000];
  const fractions = [0, 0.1, TAP_BACK_ZONE - 1e-9, TAP_BACK_ZONE, TAP_BACK_ZONE + 1e-9, 0.5, 1];
  let n = 0;
  for (const dx of dxs) for (const dy of dys) for (const elapsedMs of times) for (const startFraction of fractions) {
    const input = { dx, dy, elapsedMs, startFraction };
    assert.equal(logic.decideGesture(input), decideGesture(input), JSON.stringify(input));
    n++;
  }
  assert.ok(n > 5000);
  for (const bad of [NaN, Infinity, undefined as unknown as number]) assert.equal(logic.decideGesture({ dx: bad, dy: 0, elapsedMs: 0, startFraction: 0 }), null);
});

test("player: the whole program is valid JavaScript and cannot end its own <script> element", () => {
  assert.doesNotThrow(() => new Function(PLAYER_SOURCE));
  assert.doesNotMatch(PLAYER_SOURCE, /<\/script/i);
  assert.doesNotMatch(PLAYER_SOURCE, /https?:\/\//, "the player never contacts anything");
  assert.doesNotMatch(PLAYER_SOURCE, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|importScripts|eval)\b/, "no network and no eval");
});

test("player: the words it shows match the viewer's", async () => {
  const video = await readFile("src/app/ui/stored-video.tsx", "utf8");
  const image = await readFile("src/app/ui/stored-image.tsx", "utf8");
  const viewer = await readFile("src/app/ui/deck-viewer.tsx", "utf8");
  for (const label of ["Play video", "Pause video", "Video unavailable"]) {
    assert.ok(video.includes(label), `viewer: ${label}`);
    assert.ok(PLAYER_SOURCE.includes(label), `saved copy: ${label}`);
  }
  assert.ok(image.includes("Picture unavailable") && PLAYER_SOURCE.includes("Picture unavailable"));
  assert.ok(video.includes("❚❚") && video.includes("▶"), "the viewer's own symbols");
  assert.ok(PLAYER_SOURCE.includes("❚❚") && PLAYER_SOURCE.includes("▶"), "the same symbols in the saved copy");
  assert.ok(viewer.includes("Slide {index + 1} of {count}") && PLAYER_SOURCE.includes('"Slide " + (index + 1) + " of " + layers.length'));
  assert.ok(viewer.includes('aria-label="Previous slide"') && viewer.includes('aria-label="Next slide"'));
});

// ---------------------------------------------------------------- fonts

const text = (id: string, font: TextElement["font"], value: string): TextElement => ({ id, type: "text", x: 0, y: 0, w: 1, h: 0.2, rotation: 0, text: value, font, size: 0.05, color: "#000000", bold: false, italic: false, align: "left" });
const deckOf = (...texts: TextElement[]): Deck => ({ v: 1, ratio: "1:1", slides: [{ background: { kind: "solid", color: "#ffffff" }, elements: texts }] });

test("fonts: only the fonts a deck's text uses, and only the characters it has", () => {
  const d = deckOf(text("a", "poppins", "Hi 🎂"), text("b", "pacifico", "Yo"));
  assert.deepEqual([...usedFontFamilies(d)].sort(), ["Pacifico", "Poppins"]);
  assert.deepEqual([...deckCodepoints(d)].sort((x, y) => x - y), [..."Hi Yo"].map((c) => c.codePointAt(0) as number).concat([0x1f382]).sort((x, y) => x - y).filter((v, i, a) => a.indexOf(v) === i));
  assert.equal(usedFontFamilies(deckOf()).size, 0);
});

test("fonts: unicode ranges are read the way a browser reads them", () => {
  assert.deepEqual(parseUnicodeRange("U+0900-097F, U+0131,u+4??"), [[0x900, 0x97f], [0x131, 0x131], [0x400, 0x4ff]]);
  assert.deepEqual(parseUnicodeRange("garbage, U+12-"), []);
  assert.deepEqual(parseUnicodeRange("U+0000-00FF,U+2000-206F"), [[0, 0xff], [0x2000, 0x206f]]);
});

async function poppinsBlocks(): Promise<string[]> {
  const css = await readFile("node_modules/@fontsource/poppins/400.css", "utf8");
  // The stylesheet puts a "/* name */" comment before each rule, so take the rules themselves, not the text between them.
  return css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
}

test("fonts: with the real Poppins stylesheet, English text takes the Latin file and Hindi text takes the Devanagari one", async () => {
  const blocks = await poppinsBlocks();
  assert.ok(blocks.length >= 3);
  const families = new Set(["Poppins"]);
  const pick = (value: string) => blocks.filter((b) => wantFontFace(b, families, deckCodepoints(deckOf(text("a", "poppins", value))))).map((b) => /poppins-([a-z-]+)-400-normal/.exec(b)?.[1]);
  assert.deepEqual(pick("Happy birthday"), ["latin"]);
  assert.deepEqual(pick("जन्मदिन").sort(), ["devanagari"]);
  assert.deepEqual(pick("जन्मदिन मुबारक").sort(), ["devanagari", "latin"], "the space between the words is in the Latin file, as a browser would also load it");
  assert.deepEqual(pick("Happy जन्मदिन").sort(), ["devanagari", "latin"]);
  assert.deepEqual(pick("Café"), ["latin"], "é is in the Latin file");
  assert.equal(blocks.filter((b) => wantFontFace(b, new Set(["Pacifico"]), new Set([65]))).length, 0, "another family's rules are not wanted");
  assert.equal(wantFontFace("@font-face { font-family: Poppins; src: url(a.woff2) }", families, new Set([65])), true, "no unicode-range means every character");
});

test("fonts: a rule is described and its file picked the same from the source and from the browser's printed form", async () => {
  const block = (await poppinsBlocks()).find((b) => b.includes("poppins-latin-400-normal")) as string;
  assert.deepEqual(describeFontFace(block).family, "Poppins");
  assert.equal(pickFontUrl(block), "./files/poppins-latin-400-normal.woff2");
  const printed = `@font-face { font-family: Poppins; font-style: normal; font-display: swap; font-weight: 400; src: url("/_next/static/media/a.woff") format("woff"), url("/_next/static/media/b.woff2") format("woff2"); unicode-range: U+0000-00FF, U+0131; }`;
  assert.equal(describeFontFace(printed).family, "Poppins");
  assert.equal(describeFontFace(printed).unicodeRange, "U+0000-00FF, U+0131");
  assert.equal(pickFontUrl(printed), "/_next/static/media/b.woff2", "woff2 first, whatever the order");
  assert.equal(pickFontUrl("@font-face { font-family: X; src: url(only.woff) format('woff'); }"), "only.woff");
  assert.equal(pickFontUrl("@font-face { font-family: X; }"), null);
});

test("fonts: embedding replaces the font's address with its own bytes and keeps everything else", async () => {
  const block = (await poppinsBlocks()).find((b) => b.includes("poppins-latin-400-normal")) as string;
  const out = embedFontSource(block, "data:font/woff2;base64,AAAA");
  assert.match(out, /src: url\("data:font\/woff2;base64,AAAA"\) format\("woff2"\);/);
  assert.doesNotMatch(out, /\.woff|files\//);
  assert.match(out, /unicode-range: U\+0000-00FF/);
  assert.match(out, /font-family: 'Poppins'/);
  assert.equal((out.match(/src:/g) ?? []).length, 1);
  assert.throws(() => embedFontSource(block, 'data:font/woff2;base64,AA")x'));
});

// ---------------------------------------------------------------- building the file

const UUID1 = "11111111-1111-4111-8111-111111111111";
const UUID2 = "22222222-2222-4222-8222-222222222222";
const classes: SavedClasses = {
  viewer: "v", stage: "s", nav: "n", dots: "ds", dot: "d", dotActive: "da", layer: "l", top: "t", below: "b", off: "o",
  enter: { fade: "ef", "slide-next": "esn", "slide-prev": "esp", zoom: "ez" }, playButton: "pb", playing: "pl", missing: "ms",
};
const good = (): SavedSurprise => ({
  title: "A surprise for you",
  css: ".s{color:red}",
  aspect: 1,
  slides: [`<div><img class="p" src="fq-media:${UUID1}" alt=""><p>Hello</p></div>`, `<div><video src="fq-media:${UUID2}#t=0.001" preload="metadata"></video></div>`],
  config: { count: 2, transition: "fade", transitionMs: 450, classes },
  media: [{ id: UUID1, mime: "image/png", base64: ["iVBO", "Rw0K"] }, { id: UUID2, mime: "video/mp4", base64: ["AAAA"] }],
});
const join = (p: string[]) => p.join("");

test("build: placeholder addresses become markers, once per file, in the order first used", () => {
  const r = rewriteMediaRefs(`<img class="p" src="fq-media:${UUID2}" alt=""><video src="fq-media:${UUID1}#t=0.001"></video><img src="fq-media:${UUID2}">`);
  assert.deepEqual(r.ids, [UUID2, UUID1]);
  assert.equal(r.html, `<img class="p" data-fq-media="${UUID2}" alt=""><video data-fq-media="${UUID1}"></video><img data-fq-media="${UUID2}">`);
  assert.deepEqual(rewriteMediaRefs("<p>nothing here</p>"), { html: "<p>nothing here</p>", ids: [] });
});

test("build: a good surprise becomes one page that holds everything and points at nothing else", () => {
  const html = join(buildSurpriseParts(good()));
  assert.match(html, /^<!doctype html><html lang="en">/);
  assert.match(html, /<title>A surprise for you<\/title>/);
  assert.match(html, /<style>\.s\{color:red\}html\{color-scheme/);
  assert.match(html, /<div class="s" style="--ar:1" role="group"[^>]* data-fq-stage/);
  assert.match(html, new RegExp(`<div class="l t"><div><img class="p" data-fq-media="${UUID1}" alt=""><p>Hello</p></div></div><div class="l o">`));
  assert.match(html, new RegExp(`<script type="text/plain" data-fq-media="${UUID1}" data-type="image/png">iVBORw0K</script>`));
  assert.match(html, new RegExp(`<script type="text/plain" data-fq-media="${UUID2}" data-type="video/mp4">AAAA</script>`));
  assert.match(html, /data-fq-prev aria-label="Previous slide" disabled/);
  assert.match(html, /Slide 1 of 2/);
  const markup = html.split("<script")[0];
  assert.equal((markup.match(/data-fq-dot/g) ?? []).length, 2, "one dot per slide (the player's own mention does not count)");
  const config = /<script type="application\/json" id="fq-config">(.*?)<\/script>/.exec(html);
  assert.deepEqual(JSON.parse((config as RegExpExecArray)[1]), good().config);
  assert.doesNotMatch(html, /fq-media:|\/api\/media|<link|<iframe|src="http/);
  assert.equal((html.match(/<script/g) ?? []).length, 4, "settings, two files and the player");
  assert.equal((html.match(/<\/script>/g) ?? []).length, 4);
  assert.ok(html.endsWith("</script></body></html>"));
});

test("build: a one-slide surprise has no navigation bar", () => {
  const s = good();
  s.slides = [s.slides[0]];
  s.config = { ...s.config, count: 1 };
  s.media = [s.media[0]];
  const html = join(buildSurpriseParts(s));
  assert.doesNotMatch(html.split("<script")[0], /data-fq-prev|data-fq-next|data-fq-dot/);
});

test("build: a title or a setting can never break out of its place", () => {
  const s = good();
  s.title = `</title><script>alert(1)</script> "q" & 'a'`;
  s.config = { ...s.config, transition: "fade" };
  const html = join(buildSurpriseParts(s));
  assert.match(html, /<title>&lt;\/title&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt; &quot;q&quot; &amp; &#39;a&#39;<\/title>/);
  assert.equal(escapeHtml("<&>\"'"), "&lt;&amp;&gt;&quot;&#39;");
  const j = jsonForScript({ a: "</script><!--", b: "\u2028", c: "&" });
  assert.doesNotMatch(j, /[<>&\u2028\u2029]/);
  assert.deepEqual(JSON.parse(j), { a: "</script><!--", b: "\u2028", c: "&" });
});

test("build: nothing is written unless it is all there and all inside the file", () => {
  const bad = (mutate: (s: SavedSurprise) => void, why: RegExp) => {
    const s = good();
    mutate(s);
    assert.throws(() => buildSurpriseParts(s), why);
  };
  bad((s) => { s.media = [s.media[0]]; }, /was not embedded/);
  bad((s) => { s.media.push({ id: "33333333-3333-4333-8333-333333333333", mime: "image/png", base64: ["AAAA"] }); }, /no slide uses/);
  bad((s) => { s.media[1] = { ...s.media[1], id: UUID1 }; }, /twice/);
  bad((s) => { s.media[0] = { ...s.media[0], mime: "text/html" }; }, /type that is not allowed/);
  bad((s) => { s.media[0] = { ...s.media[0], base64: ["<script>"] }; }, /not valid base64/);
  bad((s) => { s.media[0] = { ...s.media[0], id: "../../etc" }; }, /invalid id/);
  bad((s) => { s.slides[0] = `<img src="/api/media/${UUID1}">`; }, /still points outside/);
  bad((s) => { s.slides[0] = `<div style="background:url(/api/media/${UUID1})"></div>`; }, /still points outside/);
  bad((s) => { s.slides[0] = `<img src="fq-media:not-an-id">`; }, /still points outside/);
  bad((s) => { s.slides[0] = `<link rel="stylesheet" href="x.css">`; }, /still points outside/);
  bad((s) => { s.slides[0] = `<script>1</script>`; }, /script tag/);
  bad((s) => { s.css = "a{}</style><script>x</script>"; }, /closing style tag/);
  bad((s) => { s.css = '@font-face{src:url("https://x.test/a.woff2")}'; }, /styles point outside/);
  bad((s) => { s.css = "a{background:url(/x.png)}"; }, /styles point outside/);
  bad((s) => { s.css = '@import "x.css";'; }, /styles point outside/);
  bad((s) => { s.config = { ...s.config, count: 3 }; }, /slide count/);
  bad((s) => { s.slides = []; s.config = { ...s.config, count: 0 }; s.media = []; }, /slide count/);
  bad((s) => { s.aspect = NaN; }, /shape/);
});

test("build: embedded fonts and in-file references are fine in the styles", () => {
  const s = good();
  s.css = '@font-face{font-family:A;src:url("data:font/woff2;base64,AAAA") format("woff2")}.x{fill:url(#g)}';
  assert.doesNotThrow(() => buildSurpriseParts(s));
});

test("build: a person's own text may mention the words the checks look for", () => {
  const s = good();
  s.slides[0] = `<div><img data-x src="fq-media:${UUID1}" alt=""><p>see /api/media/${UUID1} and fq-media: and src=&quot;fq-media:</p></div>`;
  assert.doesNotThrow(() => buildSurpriseParts(s));
});
