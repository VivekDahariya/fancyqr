import { test } from "node:test";
import assert from "node:assert/strict";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import { uploadPictures, msgPhotoCount } from "./client-batch.ts";
import type { UploadedPicture } from "./client-upload.ts";
import { MSG_IMAGE_TOO_BIG, MSG_IMAGE_TYPE } from "./messages.ts";

const file = (name: string, type = "image/jpeg", size = 1000) => ({ name, type, size }) as unknown as File;
const idFor = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function fakeUpload(failOn: number[] = []) {
  const sent: string[] = [];
  const fn = async (f: File): Promise<Result<UploadedPicture>> => {
    sent.push(f.name);
    const n = sent.length;
    return failOn.includes(n) ? fail("Server said no.") : ok({ id: idFor(n), width: 10, height: 10 });
  };
  return { fn, sent };
}

test("batch: the ids come back in the order the files were given", async () => {
  const u = fakeUpload();
  const r = await uploadPictures([file("a"), file("b"), file("c")], 3, u.fn);
  assert.deepEqual(r, { ok: true, value: [idFor(1), idFor(2), idFor(3)] });
  assert.deepEqual(u.sent, ["a", "b", "c"], "one after another, in order");
});

test("batch: the wrong number of files sends nothing", async () => {
  for (const [files, n] of [[[], 1], [[file("a"), file("b")], 1], [[file("a")], 3], [[file("a"), file("b"), file("c"), file("d")], 3]] as const) {
    const u = fakeUpload();
    const r = await uploadPictures(files, n, u.fn);
    assert.deepEqual(r, { ok: false, error: msgPhotoCount(n) });
    assert.equal(u.sent.length, 0);
  }
  assert.equal(msgPhotoCount(1), "Choose one photo.");
  assert.equal(msgPhotoCount(3), "Choose exactly 3 photos.");
});

test("batch: one bad file stops everything before anything is sent, and says which photo", async () => {
  const u = fakeUpload();
  let r = await uploadPictures([file("a"), file("b", "image/gif"), file("c")], 3, u.fn);
  assert.deepEqual(r, { ok: false, error: `Photo 2: ${MSG_IMAGE_TYPE}` });
  r = await uploadPictures([file("a"), file("b"), file("c", "image/png", 6 * 1024 * 1024)], 3, u.fn);
  assert.deepEqual(r, { ok: false, error: `Photo 3: ${MSG_IMAGE_TOO_BIG}` });
  assert.equal(u.sent.length, 0, "nothing was uploaded for nothing");
});

test("batch: a single photo's problem is not numbered", async () => {
  const r = await uploadPictures([file("a", "image/gif")], 1, fakeUpload().fn);
  assert.deepEqual(r, { ok: false, error: MSG_IMAGE_TYPE });
});

test("batch: an upload that fails stops the rest and says which photo", async () => {
  const u = fakeUpload([2]);
  const r = await uploadPictures([file("a"), file("b"), file("c")], 3, u.fn);
  assert.deepEqual(r, { ok: false, error: "Photo 2: Server said no." });
  assert.deepEqual(u.sent, ["a", "b"], "the third is never sent");
});

