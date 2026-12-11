import { test } from "node:test";
import assert from "node:assert/strict";
import { GEOMETRY, LIMITS, RATIOS } from "./config.ts";
import { canAddPicture, canAddVideo, newPicture, newVideo, pictureCount, videoCount } from "./media-elements.ts";
import { aspectOf } from "./stage.ts";
import { buildTemplate } from "./templates.ts";
import type { Deck } from "./types.ts";
import { parseDeck } from "./validate.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const uuid = (n: number) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;

/** The box as it appears on the screen, in stage widths: width, height. */
const screenBox = (el: { w: number; h: number }, ratio: (typeof RATIOS)[number]) => ({ w: el.w, h: el.h / aspectOf(ratio) });

test("picture: a new picture keeps its own proportions on the screen, in every slide shape", () => {
  for (const ratio of RATIOS) {
    for (const [width, height] of [[1000, 1000], [4000, 3000], [3000, 4000], [1920, 1080], [1080, 1920], [600, 300], [300, 600]] as const) {
      const el = newPicture({ id: ID, width, height }, ratio);
      const box = screenBox(el, ratio);
      assert.ok(Math.abs(box.w / box.h - width / height) < 0.002, `${ratio} ${width}x${height}: ${box.w / box.h}`);
    }
  }
});

test("picture: a new picture is centred, fits inside the slide, and is large", () => {
  for (const ratio of RATIOS) {
    for (const [width, height] of [[1000, 1000], [4000, 3000], [1080, 1920], [2400, 100], [100, 2400]] as const) {
      const el = newPicture({ id: ID, width, height }, ratio);
      assert.ok(el.x >= 0 && el.y >= 0 && el.x + el.w <= 1.0001 && el.y + el.h <= 1.0001, `${ratio} ${width}x${height} inside`);
      assert.ok(Math.abs(el.x + el.w / 2 - 0.5) < 1e-4 && Math.abs(el.y + el.h / 2 - 0.5) < 1e-4, "centred");
      assert.ok(Math.max(el.w, el.h) >= 0.6, `${ratio} ${width}x${height} is not tiny`);
      assert.ok(el.w >= GEOMETRY.sizeMin && el.h >= GEOMETRY.sizeMin && el.w <= GEOMETRY.sizeMax && el.h <= GEOMETRY.sizeMax);
      assert.equal(el.rotation, 0);
    }
  }
});

test("picture: extreme shapes are limited so the box never collapses to a sliver", () => {
  const strip = newPicture({ id: ID, width: 2400, height: 1 }, "1:1");
  assert.ok(strip.h >= 0.1, String(strip.h));
  const needle = newPicture({ id: ID, width: 1, height: 2400 }, "1:1");
  assert.ok(needle.w >= 0.1, String(needle.w));
});

test("picture: bad sizes still give a valid square-ish box", () => {
  for (const [width, height] of [[0, 0], [-5, 10], [10, 0], [Number.NaN, 5]] as const) {
    const el = newPicture({ id: ID, width, height }, "1:1");
    assert.ok(Number.isFinite(el.w) && Number.isFinite(el.h) && el.w > 0 && el.h > 0, `${width}x${height}`);
  }
});

test("picture: ids are fresh and the file id is kept", () => {
  const a = newPicture({ id: ID, width: 10, height: 10 }, "1:1");
  const b = newPicture({ id: ID, width: 10, height: 10 }, "1:1");
  assert.notEqual(a.id, b.id);
  assert.equal(a.mediaId, ID);
  assert.equal(a.type, "image");
});

test("picture: the saved format accepts what is made, in every slide shape", () => {
  for (const ratio of RATIOS) {
    const deck = buildTemplate("blank")!;
    const d: Deck = { ...deck, ratio, slides: [{ ...deck.slides[0], elements: [newPicture({ id: ID, width: 4032, height: 3024 }, ratio)] }] };
    assert.ok(parseDeck(JSON.parse(JSON.stringify(d))).ok, ratio);
  }
});

test("picture: counting and limits", () => {
  const deck = buildTemplate("blank")!;
  assert.equal(pictureCount(deck), 0);
  assert.equal(canAddPicture(deck, 0), null);
  for (let i = 0; i < LIMITS.images; i++) deck.slides[0].elements.push(newPicture({ id: uuid(i), width: 10, height: 10 }, deck.ratio));
  assert.equal(pictureCount(deck), LIMITS.images);
  assert.match(canAddPicture(deck, 0) ?? "", /at most 5 pictures/);
  // the same file placed twice is still one picture
  const twice = buildTemplate("blank")!;
  twice.slides[0].elements.push(newPicture({ id: ID, width: 10, height: 10 }, twice.ratio), newPicture({ id: ID, width: 10, height: 10 }, twice.ratio));
  assert.equal(pictureCount(twice), 1);
});

test("picture: a full slide and a missing slide are refused with a reason", () => {
  const deck = buildTemplate("blank")!;
  for (let i = 0; i < LIMITS.elementsPerSlide; i++) deck.slides[0].elements.push({ ...newPicture({ id: ID, width: 10, height: 10 }, deck.ratio), id: `e${i}`.padEnd(17, "0") });
  assert.match(canAddPicture(deck, 0) ?? "", /at most 20 elements/);
  assert.equal(canAddPicture(deck, 5) !== null, true);
});

// ---- videos ----

test("video: a new video keeps its own proportions on the screen, in every slide shape", () => {
  for (const ratio of RATIOS) {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1000, 1000], [640, 480], [3840, 2160]] as const) {
      const el = newVideo({ id: ID, width, height }, ratio);
      const box = screenBox(el, ratio);
      assert.ok(Math.abs(box.w / box.h - width / height) < 0.002, `${ratio} ${width}x${height}: ${box.w / box.h}`);
      assert.equal(el.type, "video");
      assert.equal(el.mediaId, ID);
      assert.equal(el.rotation, 0);
    }
  }
});

test("video: a new video is centred, fits inside the slide and is large", () => {
  for (const ratio of RATIOS) {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [2400, 100], [100, 2400]] as const) {
      const el = newVideo({ id: ID, width, height }, ratio);
      assert.ok(el.x >= 0 && el.y >= 0 && el.x + el.w <= 1.0001 && el.y + el.h <= 1.0001, `${ratio} ${width}x${height} inside`);
      assert.ok(Math.abs(el.x + el.w / 2 - 0.5) < 1e-4 && Math.abs(el.y + el.h / 2 - 0.5) < 1e-4, "centred");
      assert.ok(Math.max(el.w, el.h) >= 0.6, `${ratio} ${width}x${height} is not tiny`);
    }
  }
});

test("video: bad sizes still give a valid box, and ids are fresh", () => {
  for (const [width, height] of [[0, 0], [-5, 10], [10, 0], [Number.NaN, 5]] as const) {
    const el = newVideo({ id: ID, width, height }, "9:16");
    assert.ok(Number.isFinite(el.w) && Number.isFinite(el.h) && el.w > 0 && el.h > 0, `${width}x${height}`);
  }
  assert.notEqual(newVideo({ id: ID, width: 1, height: 1 }, "1:1").id, newVideo({ id: ID, width: 1, height: 1 }, "1:1").id);
});

test("video: the saved format accepts what is made, in every slide shape", () => {
  for (const ratio of RATIOS) {
    const deck = buildTemplate("blank")!;
    const d: Deck = { ...deck, ratio, slides: [{ ...deck.slides[0], elements: [newVideo({ id: ID, width: 1920, height: 1080 }, ratio)] }] };
    assert.ok(parseDeck(JSON.parse(JSON.stringify(d))).ok, ratio);
  }
});

test("video: counting and limits (two videos, counted by file, separate from pictures)", () => {
  const deck = buildTemplate("blank")!;
  assert.equal(videoCount(deck), 0);
  assert.equal(canAddVideo(deck, 0), null);
  deck.slides[0].elements.push(newVideo({ id: uuid(1), width: 10, height: 10 }, deck.ratio));
  assert.equal(videoCount(deck), 1);
  assert.equal(canAddVideo(deck, 0), null);
  deck.slides[0].elements.push(newVideo({ id: uuid(2), width: 10, height: 10 }, deck.ratio));
  assert.equal(videoCount(deck), LIMITS.videos);
  assert.match(canAddVideo(deck, 0) ?? "", /at most 2 videos/);
  // pictures neither use up nor are blocked by the video allowance
  assert.equal(pictureCount(deck), 0);
  assert.equal(canAddPicture(deck, 0), null);
  deck.slides[0].elements.push(newPicture({ id: uuid(3), width: 10, height: 10 }, deck.ratio));
  assert.equal(videoCount(deck), LIMITS.videos);
  assert.equal(pictureCount(deck), 1);
  // the same file placed twice is still one video
  const twice = buildTemplate("blank")!;
  twice.slides[0].elements.push(newVideo({ id: ID, width: 10, height: 10 }, twice.ratio), newVideo({ id: ID, width: 10, height: 10 }, twice.ratio));
  assert.equal(videoCount(twice), 1);
  assert.equal(canAddVideo(twice, 0), null);
});

test("video: a full slide and a missing slide are refused with a reason", () => {
  const deck = buildTemplate("blank")!;
  for (let i = 0; i < LIMITS.elementsPerSlide; i++) deck.slides[0].elements.push({ ...newPicture({ id: ID, width: 10, height: 10 }, deck.ratio), id: `e${i}`.padEnd(17, "0") });
  assert.match(canAddVideo(deck, 0) ?? "", /at most 20 elements/);
  assert.equal(canAddVideo(deck, 5) !== null, true);
});
