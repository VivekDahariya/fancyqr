import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { MEDIA_LIMITS } from "./config.ts";
import { MSG_UPLOAD_FAILED, MSG_UPLOAD_LOGIN, MSG_UPLOAD_NETWORK } from "./client-upload.ts";
import { uploadPictureDirect, uploadVideoDirect, type PutFile, type UploadTarget } from "./client-direct.ts";
import { MSG_VIDEO_UNPLAYABLE, MSG_VIDEO_UPLOAD_FAILED, prepareVideo, type VideoEnv } from "./client-video.ts";
import { MSG_EMPTY_FILE, MSG_IMAGE_TOO_BIG, MSG_IMAGE_TYPE } from "./messages.ts";
import { MSG_VIDEO_TOO_BIG, MSG_VIDEO_TYPE } from "./video-messages.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const picture = (bytes = 100, type = "image/png") => new File([new Uint8Array(bytes)], "a.png", { type });
const video = (bytes = 100, type = "video/mp4") => new File([new Uint8Array(bytes)], "a.mp4", { type });
const json = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const TARGET = { direct: true, uploadId: ID, url: "https://bucket.example/b/up-1?X-Amz-Signature=abc", method: "PUT", headers: { "Content-Type": "application/octet-stream" } };
const PICTURE_DONE = { id: ID, kind: "image", mime: "image/png", bytes: 90, width: 640, height: 480 };
const VIDEO_DONE = { id: ID, kind: "video", mime: "video/mp4", bytes: 100 };

type Call = { url: string; init: RequestInit | undefined };
/** A fake site: answers each call in turn, in the order the code is expected to make them. */
function site(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const a = answers.shift();
    if (a === undefined) throw new Error(`unexpected call to ${url}`);
    if (a instanceof Error) throw a;
    return a;
  }) as unknown as typeof fetch;
  return { calls, fetchFn, left: () => answers.length };
}
/** A fake bucket connection. */
function bucket(status: number | null = 200, fractions: number[] = []) {
  const sent: { target: UploadTarget; file: Blob }[] = [];
  const put: PutFile = async (target, file, onProgress) => {
    sent.push({ target, file });
    for (const f of fractions) onProgress?.(f);
    return status;
  };
  return { sent, put };
}

test("direct picture: start, send to the bucket, finish — in that order, with what the site said", async () => {
  const s = site(json(201, TARGET), json(201, PICTURE_DONE));
  const b = bucket();
  const f = picture(321);
  assert.deepEqual(await uploadPictureDirect(f, { fetchFn: s.fetchFn, put: b.put }), { ok: true, value: { id: ID, width: 640, height: 480 } });
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[0].url, "/api/media/direct");
  assert.equal(s.calls[0].init?.method, "POST");
  assert.equal(s.calls[0].init?.credentials, "same-origin");
  assert.deepEqual(s.calls[0].init?.headers, { "Content-Type": "application/json" });
  assert.deepEqual(JSON.parse(String(s.calls[0].init?.body)), { kind: "image", size: 321 });
  assert.equal(b.sent.length, 1);
  assert.deepEqual(b.sent[0].target, { url: TARGET.url, method: "PUT", headers: TARGET.headers });
  assert.equal(b.sent[0].file, f, "the chosen file itself is sent, not a copy or a form");
  assert.equal(s.calls[1].url, `/api/media/direct/${ID}/finish`);
  assert.equal(s.calls[1].init?.method, "POST");
  assert.equal(s.calls[1].init?.credentials, "same-origin");
});

test("direct video: the same three steps, with the video kind and the video answer", async () => {
  const s = site(json(201, TARGET), json(201, VIDEO_DONE));
  const b = bucket();
  assert.deepEqual(await uploadVideoDirect(video(500), { fetchFn: s.fetchFn, put: b.put }), { ok: true, value: { id: ID } });
  assert.deepEqual(JSON.parse(String(s.calls[0].init?.body)), { kind: "video", size: 500 });
  assert.equal(b.sent.length, 1);
  assert.equal(s.calls[1].url, `/api/media/direct/${ID}/finish`);
});

test("direct upload: progress is passed on while sending and reaches 100% when it has arrived", async () => {
  const seen: number[] = [];
  const s = site(json(201, TARGET), json(201, VIDEO_DONE));
  await uploadVideoDirect(video(), { fetchFn: s.fetchFn, put: bucket(200, [0, 0.4, 0.8]).put, onProgress: (f) => seen.push(f) });
  assert.deepEqual(seen, [0, 0.4, 0.8, 1]);
});

test("direct upload: when storage cannot take browser uploads, the ordinary upload is used and nothing is sent to a bucket", async () => {
  const b = bucket();
  const p = site(json(200, { direct: false }), json(201, { id: ID, width: 10, height: 20 }));
  assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: p.fetchFn, put: b.put }), { ok: true, value: { id: ID, width: 10, height: 20 } });
  assert.deepEqual(p.calls.map((c) => c.url), ["/api/media/direct", "/api/media"]);
  assert.ok(p.calls[1].init?.body instanceof FormData);
  const v = site(json(200, { direct: false }), json(201, VIDEO_DONE));
  assert.deepEqual(await uploadVideoDirect(video(), { fetchFn: v.fetchFn, put: b.put }), { ok: true, value: { id: ID } });
  assert.deepEqual(v.calls.map((c) => c.url), ["/api/media/direct", "/api/media/video"]);
  assert.equal(b.sent.length, 0);
});

test("direct upload: a file that cannot work is refused before the site is asked anything", async () => {
  const s = site();
  const o = { fetchFn: s.fetchFn, put: bucket().put };
  assert.deepEqual(await uploadPictureDirect(picture(0), o), { ok: false, error: MSG_EMPTY_FILE });
  assert.deepEqual(await uploadPictureDirect(picture(MEDIA_LIMITS.imageBytes + 1), o), { ok: false, error: MSG_IMAGE_TOO_BIG });
  assert.deepEqual(await uploadPictureDirect(picture(10, "video/mp4"), o), { ok: false, error: MSG_IMAGE_TYPE });
  assert.deepEqual(await uploadVideoDirect(video(0), o), { ok: false, error: MSG_EMPTY_FILE });
  assert.deepEqual(await uploadVideoDirect(video(10, "image/png"), o), { ok: false, error: MSG_VIDEO_TYPE });
  assert.equal(s.calls.length, 0);
  // the size check on videos looks at the size only, so build a fake File of that size without allocating it
  const huge = { size: MEDIA_LIMITS.videoBytes + 1, type: "video/mp4" } as unknown as File;
  assert.deepEqual(await uploadVideoDirect(huge, o), { ok: false, error: MSG_VIDEO_TOO_BIG });
  assert.equal(s.calls.length, 0);
});

test("direct upload: when the site refuses to start, its words are shown and nothing is sent anywhere", async () => {
  const b = bucket();
  const no = site(json(400, { error: "Your account has no room for this file (150 MB in total)." }));
  assert.deepEqual(await uploadVideoDirect(video(), { fetchFn: no.fetchFn, put: b.put }), { ok: false, error: "Your account has no room for this file (150 MB in total)." });
  const login = site(json(401, {}));
  assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: login.fetchFn, put: b.put }), { ok: false, error: MSG_UPLOAD_LOGIN });
  const odd = site(json(500, "<html>oops</html>"));
  assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: odd.fetchFn, put: b.put }), { ok: false, error: MSG_UPLOAD_FAILED });
  const oddVideo = site(json(503, {}));
  assert.deepEqual(await uploadVideoDirect(video(), { fetchFn: oddVideo.fetchFn, put: b.put }), { ok: false, error: MSG_VIDEO_UPLOAD_FAILED });
  const long = site(json(400, { error: "x".repeat(500) }));
  assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: long.fetchFn, put: b.put }), { ok: false, error: MSG_UPLOAD_FAILED });
  const down = site(new TypeError("network"));
  assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: down.fetchFn, put: b.put }), { ok: false, error: MSG_UPLOAD_NETWORK });
  assert.equal(b.sent.length, 0);
});

test("direct upload: an address that is not exactly what the site promises is never used", async () => {
  const b = bucket();
  const bad: Record<string, unknown>[] = [
    { ...TARGET, url: "javascript:alert(1)" },
    { ...TARGET, url: "ftp://bucket.example/x" },
    { ...TARGET, url: "not a url" },
    { ...TARGET, url: 5 },
    { ...TARGET, method: "POST" },
    { ...TARGET, method: undefined },
    { ...TARGET, uploadId: "../x" },
    { ...TARGET, uploadId: 5 },
    { ...TARGET, direct: "yes" },
    { ...TARGET, headers: null },
    { ...TARGET, headers: [] },
    { ...TARGET, headers: { a: 1 } },
    { ...TARGET, headers: { a: "1", b: "2", c: "3", d: "4", e: "5" } },
  ];
  for (const t of bad) {
    const s = site(json(201, t));
    assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: s.fetchFn, put: b.put }), { ok: false, error: MSG_UPLOAD_FAILED }, JSON.stringify(t));
    assert.equal(s.calls.length, 1, "no finish either: there is nothing to finish");
  }
  assert.equal(b.sent.length, 0);
});

test("direct upload: if the bucket does not take the file, the reserved room is given back and the maker is told", async () => {
  const refused = site(json(201, TARGET), json(400, { error: "This upload is no longer available. Please choose the file again." }));
  assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: refused.fetchFn, put: bucket(403).put }), { ok: false, error: MSG_UPLOAD_FAILED });
  assert.equal(refused.calls.length, 2);
  assert.equal(refused.calls[1].url, `/api/media/direct/${ID}/finish`, "finish is used to cancel");
  const offline = site(json(201, TARGET), json(400, {}));
  assert.deepEqual(await uploadVideoDirect(video(), { fetchFn: offline.fetchFn, put: bucket(null).put }), { ok: false, error: MSG_UPLOAD_NETWORK });
  assert.equal(offline.calls.length, 2);
  // even if the cancel cannot be sent, the maker still gets the answer
  const deaf = site(json(201, TARGET), new TypeError("network"));
  assert.deepEqual(await uploadVideoDirect(video(), { fetchFn: deaf.fetchFn, put: bucket(null).put }), { ok: false, error: MSG_UPLOAD_NETWORK });
  for (const status of [201, 204, 301, 403, 500]) {
    const s = site(json(201, TARGET), json(400, {}));
    assert.equal((await uploadPictureDirect(picture(), { fetchFn: s.fetchFn, put: bucket(status).put })).ok, false, String(status));
  }
});

test("direct upload: when the site refuses the finished file, its words are shown", async () => {
  const words = "That picture could not be read. Try saving it again as a JPEG or PNG.";
  const s = site(json(201, TARGET), json(400, { error: words }));
  assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: s.fetchFn, put: bucket().put }), { ok: false, error: words });
  const v = site(json(201, TARGET), json(401, {}));
  assert.deepEqual(await uploadVideoDirect(video(), { fetchFn: v.fetchFn, put: bucket().put }), { ok: false, error: MSG_UPLOAD_LOGIN });
  const down = site(json(201, TARGET), new TypeError("network"));
  assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: down.fetchFn, put: bucket().put }), { ok: false, error: MSG_UPLOAD_NETWORK });
  const odd = site(json(201, TARGET), json(500, "oops"));
  assert.deepEqual(await uploadVideoDirect(video(), { fetchFn: odd.fetchFn, put: bucket().put }), { ok: false, error: MSG_VIDEO_UPLOAD_FAILED });
});

test("direct upload: an answer that is not a real picture or video record is not trusted", async () => {
  const badPictures = [{ ...PICTURE_DONE, id: "x" }, { ...PICTURE_DONE, width: 0 }, { ...PICTURE_DONE, height: 1.5 }, { ...PICTURE_DONE, width: "640" }, {}];
  for (const r of badPictures) {
    const s = site(json(201, TARGET), json(201, r));
    assert.deepEqual(await uploadPictureDirect(picture(), { fetchFn: s.fetchFn, put: bucket().put }), { ok: false, error: MSG_UPLOAD_FAILED }, JSON.stringify(r));
  }
  for (const r of [{ ...VIDEO_DONE, id: "x" }, { ...VIDEO_DONE, kind: "image" }, {}]) {
    const s = site(json(201, TARGET), json(201, r));
    assert.deepEqual(await uploadVideoDirect(video(), { fetchFn: s.fetchFn, put: bucket().put }), { ok: false, error: MSG_VIDEO_UPLOAD_FAILED }, JSON.stringify(r));
  }
});

test("direct upload: the bucket connection is never sent the site's cookies and sends only the promised headers", async () => {
  const text = await readFile("src/lib/media/client-direct.ts", "utf8");
  assert.match(text, /xhr\.withCredentials = false/);
  assert.match(text, /for \(const \[name, value\] of Object\.entries\(target\.headers\)\) xhr\.setRequestHeader\(name, value\)/);
  assert.doesNotMatch(text, /document\.cookie|localStorage/);
});

test("video: prepareVideo checks and measures first, then uploads with the function it is given", async () => {
  const sizes: VideoEnv = {
    objectUrl: () => "blob:x",
    release: () => undefined,
    loadMetadata: () => ({ done: Promise.resolve({ width: 640, height: 360 }), cancel: () => undefined }),
  };
  const calls: File[] = [];
  const f = video();
  const r = await prepareVideo(f, { env: sizes, upload: async (file) => (calls.push(file), { ok: true as const, value: { id: ID } }) });
  assert.deepEqual(r, { ok: true, value: { id: ID, width: 640, height: 360 } });
  assert.deepEqual(calls, [f]);
  const unplayable: VideoEnv = { ...sizes, loadMetadata: () => ({ done: Promise.reject(new Error("bad")), cancel: () => undefined }) };
  assert.deepEqual(await prepareVideo(video(), { env: unplayable, upload: async () => { throw new Error("must not upload"); } }), { ok: false, error: MSG_VIDEO_UNPLAYABLE });
  assert.deepEqual(await prepareVideo(video(0), { env: sizes, upload: async () => { throw new Error("must not upload"); } }), { ok: false, error: MSG_EMPTY_FILE });
  assert.deepEqual(await prepareVideo(video(), { env: sizes, upload: async () => ({ ok: false as const, error: "no room" }) }), { ok: false, error: "no room" });
});

test("editor wiring: every upload in the editor goes through the direct functions, with progress for one file at a time", async () => {
  const editor = await readFile("src/app/ui/deck-editor.tsx", "utf8");
  assert.doesNotMatch(editor, /\buploadPicture\(/, "no upload still bypasses the direct way");
  assert.doesNotMatch(editor, /prepareVideo\(file\)/);
  assert.equal((editor.match(/uploadPictureDirect\(/g) ?? []).length, 3, "a starting layout's photos, a picture, a background picture");
  assert.match(editor, /uploadPictures\(files, t\.photos, \(f\) => uploadPictureDirect\(f\)\)/);
  assert.equal((editor.match(/uploadPictureDirect\(file, \{ onProgress: reportProgress \}\)/g) ?? []).length, 2);
  assert.match(editor, /prepareVideo\(file, \{ upload: \(f\) => uploadVideoDirect\(f, \{ onProgress: reportProgress \}\) \}\)/);
  assert.equal((editor.match(/setProgress\(null\)/g) ?? []).length, 6, "cleared before and after each of the three single uploads");
  assert.match(editor, /progress=\{progress\}/);
  const panel = await readFile("src/app/ui/element-panel.tsx", "utf8");
  assert.match(panel, /<progress max=\{100\} value=\{progress\} aria-label="Upload progress" data-testid="upload-progress" \/>/);
});
