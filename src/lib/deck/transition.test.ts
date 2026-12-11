import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DEFAULT_TRANSITION, RATIOS, TRANSITIONS } from "./config.ts";
import { changeRatio } from "./ratio.ts";
import { entranceFor, transitionOf } from "./stage.ts";
import { buildTemplatePreview } from "./templates.ts";
import type { Deck } from "./types.ts";
import { emptyDeck, parseDeck } from "./validate.ts";
import { editEverywhere, switchRatio } from "./variants.ts";

const base = () => ({ v: 1, ratio: "1:1", slides: [{ background: { kind: "solid", color: "#ffffff" }, elements: [] }] });

test("transition: a deck saved before transitions existed is still valid and has none", () => {
  const r = parseDeck(base());
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal("transition" in r.value, false, "nothing is invented for an old deck");
  assert.equal(transitionOf(r.value), "none");
});

test("transition: every listed value is accepted and kept; anything else is refused", () => {
  for (const t of TRANSITIONS) {
    const r = parseDeck({ ...base(), transition: t });
    assert.ok(r.ok, t);
    if (r.ok) assert.equal(r.value.transition, t);
  }
  for (const bad of ["spin", "FADE", "", " fade", null, undefined, 3, true, ["fade"], { a: 1 }, "__proto__"]) {
    assert.equal(parseDeck({ ...base(), transition: bad }).ok, false, String(bad));
  }
});

test("transition: other unknown keys are still refused", () => {
  assert.equal(parseDeck({ ...base(), transition: "fade", extra: 1 }).ok, false);
  assert.equal(parseDeck({ ...base(), extra: 1 }).ok, false);
  const missing: Record<string, unknown> = { ...base(), transition: "fade" };
  delete missing.ratio;
  assert.equal(parseDeck(missing).ok, false);
});

test("transition: new surprises start with the default; every template too", () => {
  assert.equal(DEFAULT_TRANSITION, "fade");
  assert.equal(emptyDeck().transition, DEFAULT_TRANSITION);
  for (const id of ["blank", "title-message", "photo-caption", "photo-collage", "big-wish"] as const) {
    const d = buildTemplatePreview(id);
    assert.ok(d, id);
    assert.equal(d.transition, DEFAULT_TRANSITION, id);
    assert.ok(parseDeck(d).ok, id);
  }
});

test("transition: changing the slide shape keeps it, and a deck without one stays without", () => {
  for (const t of TRANSITIONS) {
    for (const to of RATIOS) {
      const d: Deck = { ...emptyDeck(), transition: t };
      assert.equal(changeRatio(d, to).transition, t, `${t} -> ${to}`);
    }
  }
  const old = parseDeck(base());
  assert.ok(old.ok);
  if (old.ok) assert.equal("transition" in changeRatio(old.value, "16:9"), false);
});

test("transition: setting it applies to every remembered shape, so switching back never loses it", () => {
  const d = emptyDeck();
  const away = switchRatio(d, {}, "16:9");
  assert.ok(away);
  const r = editEverywhere(away.deck, away.variants, (x) => ({ ...x, transition: "zoom" }));
  assert.ok(r);
  assert.equal(r.deck.transition, "zoom");
  const back = switchRatio(r.deck, r.variants, "1:1");
  assert.ok(back);
  assert.equal(back.deck.transition, "zoom");
});

test("transition: what the arriving slide does", () => {
  assert.equal(entranceFor("none", "next"), null);
  assert.equal(entranceFor("none", "prev"), null);
  assert.equal(entranceFor("fade", "next"), "fade");
  assert.equal(entranceFor("fade", "prev"), "fade");
  assert.equal(entranceFor("zoom", "next"), "zoom");
  assert.equal(entranceFor("slide", "next"), "slide-next");
  assert.equal(entranceFor("slide", "prev"), "slide-prev");
});

test("transition: the viewer only animates through entranceFor, cleans up after itself and respects reduced motion", async () => {
  const tsx = await readFile("src/app/ui/deck-viewer.tsx", "utf8");
  const css = await readFile("src/app/ui/deck-viewer.module.css", "utf8");
  assert.match(tsx, /entranceFor\(transitionOf\(deck\)/);
  assert.match(tsx, /window\.clearTimeout\(timer\)/, "the timer is cleared on change and unmount");
  assert.match(tsx, /TRANSITION_MS/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\.layerOff\s*\{\s*display:\s*none/, "slides that are not showing stay hidden");
});
