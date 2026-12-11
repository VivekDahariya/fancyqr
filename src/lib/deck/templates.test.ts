import { test } from "node:test";
import assert from "node:assert/strict";
import { newElementId } from "./ids.ts";
import { TEMPLATES, buildTemplate, buildTemplatePreview } from "./templates.ts";
import { mediaRefs, parseDeck } from "./validate.ts";

const ID = /^[A-Za-z0-9_-]{1,36}$/;

function ids(deck: { slides: { elements: { id: string }[] }[] }): string[] {
  return deck.slides.flatMap((s) => s.elements.map((e) => e.id));
}

test("templates: the five starting points are offered in order", () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ["blank", "title-message", "photo-caption", "photo-collage", "big-wish"]);
  assert.ok(TEMPLATES.every((t) => t.name.length > 0 && t.description.length > 0));
});

const PHOTO = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const photosFor = (id: string) => TEMPLATES.find((t) => t.id === id)!.photos;

test("templates: how many pictures each one is built around", () => {
  const photos = Object.fromEntries(TEMPLATES.map((t) => [t.id, t.photos]));
  assert.deepEqual(photos, { blank: 0, "title-message": 0, "photo-caption": 1, "photo-collage": 3, "big-wish": 0 });
});

test("templates: without its pictures a photo template builds nothing", () => {
  assert.equal(buildTemplate("photo-caption"), null);
  assert.equal(buildTemplate("photo-collage"), null);
  assert.equal(buildTemplate("photo-caption", []), null);
  assert.equal(buildTemplate("photo-collage", [PHOTO(1), PHOTO(2)]), null, "too few");
  assert.equal(buildTemplate("photo-collage", [PHOTO(1), PHOTO(2), PHOTO(3), PHOTO(4)]), null, "too many");
  assert.equal(buildTemplate("photo-caption", [PHOTO(1), PHOTO(2)]), null, "too many");
});

test("templates: pictures that are not file ids, or repeat, build nothing", () => {
  for (const bad of ["nope", "", "../../etc/passwd", "00000000-0000-4000-8000-00000000000G", "ABCDEF00-0000-4000-8000-000000000001", 5, null, undefined, {}, [1]]) {
    assert.equal(buildTemplate("photo-caption", [bad]), null, String(bad));
  }
  assert.equal(buildTemplate("photo-caption", "x"), null);
  assert.equal(buildTemplate("photo-caption", PHOTO(1)), null, "a string, not a list");
  assert.equal(buildTemplate("photo-collage", [PHOTO(1), PHOTO(1), PHOTO(2)]), null, "the same file twice");
  assert.equal(buildTemplate("photo-collage", [PHOTO(1), PHOTO(1), PHOTO(2), PHOTO(3)]), null, "a repeat that makes the list one too long");
  assert.equal(buildTemplate("photo-caption", [[PHOTO(1)]]), null, "a list inside the list");
  assert.equal(buildTemplate("photo-caption", [{ toString: () => PHOTO(1) }]), null, "an object that prints like an id");
  assert.equal(buildTemplate("photo-caption", [PHOTO(1) + "x"]), null, "junk after the id");
  assert.equal(buildTemplate("photo-caption", ["x" + PHOTO(1)]), null, "junk before the id");
  assert.equal(buildTemplate("photo-caption", [PHOTO(1) + "\n"]), null, "a trailing newline");
  assert.equal(buildTemplate("photo-collage", [PHOTO(1), PHOTO(2), "x"]), null);
});

test("templates: templates without photos ignore what they are given", () => {
  for (const id of ["blank", "title-message", "big-wish"]) {
    assert.ok(buildTemplate(id), id);
    assert.ok(buildTemplate(id, ["anything", 5, null]), id);
  }
});

test("templates: the photo layouts use the pictures in the order given, each once", () => {
  const caption = buildTemplate("photo-caption", [PHOTO(7)])!;
  const pics = caption.slides[0].elements.filter((e) => e.type === "image");
  assert.deepEqual(pics.map((e) => e.type === "image" && e.mediaId), [PHOTO(7)]);
  assert.ok(caption.slides[0].elements.some((e) => e.type === "text"), "and a line of text");

  const collage = buildTemplate("photo-collage", [PHOTO(3), PHOTO(1), PHOTO(2)])!;
  const imgs = collage.slides[0].elements.filter((e) => e.type === "image");
  assert.deepEqual(imgs.map((e) => e.type === "image" && e.mediaId), [PHOTO(3), PHOTO(1), PHOTO(2)]);
  assert.deepEqual(imgs.map((e) => e.x), [...imgs.map((e) => e.x)].sort((a, b) => a - b), "left to right in the order given");
  assert.equal(new Set(imgs.map((e) => e.y)).size, 1, "side by side");
});

test("templates: the photo pictures sit inside the slide and do not overlap each other", () => {
  const collage = buildTemplate("photo-collage", [PHOTO(1), PHOTO(2), PHOTO(3)])!;
  const imgs = collage.slides[0].elements.filter((e) => e.type === "image");
  for (const e of imgs) assert.ok(e.x >= 0 && e.y >= 0 && e.x + e.w <= 1 && e.y + e.h <= 1, "inside");
  for (let i = 1; i < imgs.length; i++) assert.ok(imgs[i - 1].x + imgs[i - 1].w < imgs[i].x, "a gap between neighbours");
  const caption = buildTemplate("photo-caption", [PHOTO(1)])!.slides[0].elements;
  const [pic, label] = [caption.find((e) => e.type === "image")!, caption.find((e) => e.type === "text")!];
  assert.ok(pic.y + pic.h <= label.y, "the caption is below the photo");
  assert.ok(label.y + label.h <= 1);
});

test("templates: the thumbnails show the layout with stand-in pictures, for every template", () => {
  for (const t of TEMPLATES) {
    const d = buildTemplatePreview(t.id);
    assert.ok(d, t.id);
    assert.equal(d.slides[0].elements.filter((e) => e.type === "image").length, t.photos, t.id);
  }
});

test("templates: every template builds a valid deck exactly as the validator would store it", () => {
  for (const t of TEMPLATES) {
    const photos = Array.from({ length: t.photos }, (_, i) => PHOTO(i + 1));
    const d = buildTemplate(t.id, photos);
    assert.ok(d, t.id);
    const parsed = parseDeck(d);
    assert.ok(parsed.ok, `${t.id}: ${parsed.ok ? "" : parsed.error}`);
    assert.deepEqual(parsed.ok && parsed.value, d, `${t.id} is already clean`);
    assert.equal(d.slides.length, 1);
    assert.equal(d.ratio, "1:1");
    assert.equal(photosFor(t.id), t.photos);
    assert.equal(mediaRefs(d).imageIds.length, t.photos, "each picture is used once");
  }
});

test("templates: blank has no elements, the others have some", () => {
  assert.equal(buildTemplate("blank")!.slides[0].elements.length, 0);
  assert.ok(buildTemplate("title-message")!.slides[0].elements.length >= 2);
  assert.equal(buildTemplate("big-wish")!.slides[0].background.kind, "gradient");
});

test("templates: ids are valid, unique within a deck, and new on every build", () => {
  const a = ids(buildTemplate("title-message")!);
  const b = ids(buildTemplate("title-message")!);
  assert.equal(new Set(a).size, a.length);
  assert.ok(a.every((i) => ID.test(i)));
  assert.equal(a.filter((i) => b.includes(i)).length, 0);
});

test("templates: unknown or hostile ids build nothing", () => {
  for (const x of ["nope", "", "__proto__", "constructor", "toString", "hasOwnProperty", null, undefined, 5, {}, ["blank"]]) {
    assert.equal(buildTemplate(x), null, String(x));
  }
});

test("ids: element ids match the validator pattern and do not repeat", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const id = newElementId();
    assert.match(id, ID);
    assert.equal(id.length, 17);
    assert.ok(!seen.has(id));
    seen.add(id);
  }
});
