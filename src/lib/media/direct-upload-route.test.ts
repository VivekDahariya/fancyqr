import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const START = "src/app/api/media/direct/route.ts";
const FINISH = "src/app/api/media/direct/[id]/finish/route.ts";
const IMAGE_ROUTE = "src/app/api/media/route.ts";
const VIDEO_ROUTE = "src/app/api/media/video/route.ts";

const limitOf = (text: string, scope: string) => {
  const m = new RegExp(`scope: "${scope}"[^}]*limit: (\\d+), windowSec: (\\d+)`).exec(text);
  assert.ok(m, `no rate limit for ${scope}`);
  return [Number(m[1]), Number(m[2])];
};

test("direct upload routes: both check the site, the session and a rate limit, and take the owner only from the session", async () => {
  for (const f of [START, FINISH]) {
    const text = await readFile(f, "utf8");
    assert.match(text, /isSameOrigin\(request\.headers\.get\("origin"\)/, f);
    assert.match(text, /getCurrentUser\(\)/, f);
    assert.match(text, /rateLimit\(db/, f);
    assert.match(text, /user\.id/, f);
    assert.doesNotMatch(text, /searchParams|ownerId\s*[:=]\s*(?:body|form|record|req)/, f);
    const at = (needle: string) => text.indexOf(needle);
    assert.ok(at("isSameOrigin(request") < at("await getCurrentUser()") && at("await getCurrentUser()") < at("await rateLimit(db"), `${f}: checks run in order`);
  }
});

test("direct upload routes: starting has the same allowances as uploading through the server", async () => {
  const start = await readFile(START, "utf8");
  const image = await readFile(IMAGE_ROUTE, "utf8");
  const video = await readFile(VIDEO_ROUTE, "utf8");
  assert.deepEqual(limitOf(start, "media-upload"), limitOf(image, "media-upload"));
  assert.deepEqual(limitOf(start, "media-upload-video"), limitOf(video, "media-upload-video"));
});

test("direct upload routes: the start route answers 'not direct' before reading anything, and reads only a small body", async () => {
  const text = await readFile(START, "utf8");
  assert.match(text, /declaredLength\(/);
  assert.match(text, /length > MAX_BODY_BYTES\) return json\(\{ error: "Invalid upload\." \}, 413\)/);
  assert.match(text, /MAX_BODY_BYTES = 1024/);
  assert.ok(text.indexOf("canUploadDirectly(storage)") < text.indexOf("request.json()"));
  assert.match(text, /json\(\{ direct: false \}, 200\)/);
  assert.match(text, /startDirectUpload\(db, storage, user\.id, \{ kind: record\.kind, size: record\.size \}\)/);
});

test("direct upload routes: the finish route passes the session's owner and the address's id, nothing else", async () => {
  const text = await readFile(FINISH, "utf8");
  assert.match(text, /finishDirectUpload\(db, getStorage\(\), user\.id, id\)/);
  assert.match(text, /const \{ id \} = await context\.params/);
  assert.doesNotMatch(text, /request\.(json|formData|text)\(/, "the finish route reads no body");
});

test("direct upload routes: nothing is cached", async () => {
  for (const f of [START, FINISH]) assert.match(await readFile(f, "utf8"), /"Cache-Control": "no-store"/, f);
});
