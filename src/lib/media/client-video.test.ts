import { test } from "node:test";
import assert from "node:assert/strict";
import { MEDIA_LIMITS } from "./config.ts";
import { MSG_UPLOAD_LOGIN, MSG_UPLOAD_NETWORK } from "./client-upload.ts";
import {
  FALLBACK_VIDEO_SIZE,
  MSG_VIDEO_UNPLAYABLE,
  MSG_VIDEO_UPLOAD_FAILED,
  VIDEO_ACCEPT,
  checkVideoFile,
  measureVideo,
  prepareVideo,
  uploadVideoFile,
  type VideoEnv,
  type VideoSize,
} from "./client-video.ts";
import { MSG_EMPTY_FILE } from "./messages.ts";
import { MSG_VIDEO_TOO_BIG, MSG_VIDEO_TYPE } from "./video-messages.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const file = (bytes = 10, type = "video/mp4", name = "a.mp4") => new File([new Uint8Array(bytes)], name, { type });
const reply = (status: number, body: unknown) => (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as typeof fetch;
const created = { id: ID, kind: "video", mime: "video/mp4", bytes: 10 };

/** A fake browser: records what was loaded, cancelled and released. `behaviour` decides how the header read ends. */
function fakeEnv(behaviour: "size" | "error" | "never" | "throws-on-url" | "throws-on-load", size: VideoSize = { width: 640, height: 360 }) {
  const log = { urls: [] as string[], released: [] as string[], cancelled: 0, loads: [] as string[] };
  const env: VideoEnv = {
    objectUrl: () => {
      if (behaviour === "throws-on-url") throw new Error("no url");
      const u = `blob:fake-${log.urls.length}`;
      log.urls.push(u);
      return u;
    },
    release: (u) => log.released.push(u),
    loadMetadata: (u) => {
      log.loads.push(u);
      if (behaviour === "throws-on-load") throw new Error("no video");
      const done = behaviour === "size" ? Promise.resolve(size) : behaviour === "error" ? Promise.reject(new Error("bad")) : new Promise<VideoSize>(() => {});
      return { done, cancel: () => void log.cancelled++ };
    },
  };
  return { env, log };
}

test("client video: files that cannot work are refused before anything is sent", async () => {
  let sent = 0;
  const spy = (async () => { sent++; return new Response("{}", { status: 201 }); }) as typeof fetch;
  assert.deepEqual(await uploadVideoFile(file(0), spy), { ok: false, error: MSG_EMPTY_FILE });
  assert.deepEqual(await uploadVideoFile(file(MEDIA_LIMITS.videoBytes + 1), spy), { ok: false, error: MSG_VIDEO_TOO_BIG });
  assert.deepEqual(await uploadVideoFile(file(10, "image/jpeg", "a.jpg"), spy), { ok: false, error: MSG_VIDEO_TYPE });
  assert.deepEqual(await uploadVideoFile(file(10, "video/x-msvideo", "a.avi"), spy), { ok: false, error: MSG_VIDEO_TYPE });
  assert.deepEqual(await uploadVideoFile(file(10, "application/pdf", "a.pdf"), spy), { ok: false, error: MSG_VIDEO_TYPE });
  assert.equal(sent, 0);
});

test("client video: the exact limit and every allowed type pass; an unknown type is left to the server", () => {
  assert.equal(checkVideoFile({ size: MEDIA_LIMITS.videoBytes, type: "video/mp4" }), null);
  assert.equal(checkVideoFile({ size: MEDIA_LIMITS.videoBytes + 1, type: "video/mp4" }), MSG_VIDEO_TOO_BIG);
  for (const t of ["video/mp4", "video/quicktime", "video/webm", "video/x-m4v"]) assert.equal(checkVideoFile({ size: 5, type: t }), null, t);
  assert.equal(checkVideoFile({ size: 5, type: "" }), null);
  // the chooser offers exactly those types (and file extensions)
  for (const t of ["video/mp4", "video/quicktime", "video/webm"]) assert.ok(VIDEO_ACCEPT.split(",").includes(t), t);
  assert.ok(!VIDEO_ACCEPT.includes("image/"));
});

test("client video: it posts the file as the 'file' field to /api/media/video, same origin", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const spy = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify(created), { status: 201 }); }) as unknown as typeof fetch;
  const r = await uploadVideoFile(file(10, "video/webm", "v.webm"), spy);
  assert.deepEqual(r, { ok: true, value: { id: ID } });
  const s = seen as unknown as { url: string; init: RequestInit };
  assert.equal(s.url, "/api/media/video");
  assert.equal(s.init.method, "POST");
  assert.equal(s.init.credentials, "same-origin");
  const form = s.init.body as FormData;
  assert.ok(form instanceof FormData);
  const sent = form.get("file") as File;
  assert.equal(sent.name, "v.webm");
  assert.equal(sent.type, "video/webm");
});

test("client video: a created answer must carry a proper id and say it is a video", async () => {
  for (const body of [{ ...created, id: "nope" }, { ...created, id: 5 }, { ...created, id: "ABCDEF12-1111-4111-8111-111111111111" }, { ...created, kind: "image" }, { id: ID }, {}, "oops", null, []]) {
    assert.deepEqual(await uploadVideoFile(file(), reply(201, body)), { ok: false, error: MSG_VIDEO_UPLOAD_FAILED }, JSON.stringify(body));
  }
});

test("client video: the server's own words are shown; otherwise a plain message by status", async () => {
  assert.deepEqual(await uploadVideoFile(file(), reply(400, { error: "That video could not be read." })), { ok: false, error: "That video could not be read." });
  assert.deepEqual(await uploadVideoFile(file(), reply(429, { error: "Too many uploads. Wait a moment and try again." })), { ok: false, error: "Too many uploads. Wait a moment and try again." });
  assert.deepEqual(await uploadVideoFile(file(), reply(401, {})), { ok: false, error: MSG_UPLOAD_LOGIN });
  assert.deepEqual(await uploadVideoFile(file(), reply(500, "<html>boom</html>")), { ok: false, error: MSG_VIDEO_UPLOAD_FAILED });
  assert.deepEqual(await uploadVideoFile(file(), reply(413, { error: "x".repeat(201) })), { ok: false, error: MSG_VIDEO_UPLOAD_FAILED });
  assert.deepEqual(await uploadVideoFile(file(), reply(400, { error: "" })), { ok: false, error: MSG_VIDEO_UPLOAD_FAILED });
  assert.deepEqual(await uploadVideoFile(file(), reply(400, { error: 5 })), { ok: false, error: MSG_VIDEO_UPLOAD_FAILED });
});

test("client video: a dropped connection is a message, never an exception", async () => {
  const down = (async () => { throw new TypeError("network"); }) as typeof fetch;
  assert.deepEqual(await uploadVideoFile(file(), down), { ok: false, error: MSG_UPLOAD_NETWORK });
});

test("measure: the browser's size is used, and the file is let go afterwards", async () => {
  const { env, log } = fakeEnv("size", { width: 1080, height: 1920 });
  assert.deepEqual(await measureVideo(file(), env, 50), { ok: true, value: { width: 1080, height: 1920 } });
  assert.deepEqual(log.released, ["blob:fake-0"]);
  assert.equal(log.cancelled, 1);
  assert.deepEqual(log.loads, ["blob:fake-0"]);
});

test("measure: a browser that cannot play the file is an error, and the file is still let go", async () => {
  const { env, log } = fakeEnv("error");
  assert.deepEqual(await measureVideo(file(), env, 50), { ok: false, error: MSG_VIDEO_UNPLAYABLE });
  assert.deepEqual(log.released, ["blob:fake-0"]);
  assert.equal(log.cancelled, 1);
  const thrown = fakeEnv("throws-on-load");
  assert.deepEqual(await measureVideo(file(), thrown.env, 50), { ok: false, error: MSG_VIDEO_UNPLAYABLE });
  assert.deepEqual(thrown.log.released, ["blob:fake-0"]);
});

test("measure: a browser that is only slow gets the usual wide shape after the wait", async () => {
  const { env, log } = fakeEnv("never");
  const started = Date.now();
  assert.deepEqual(await measureVideo(file(), env, 40), { ok: true, value: { ...FALLBACK_VIDEO_SIZE } });
  assert.ok(Date.now() - started >= 35, "it waited");
  assert.deepEqual(log.released, ["blob:fake-0"]);
  assert.equal(log.cancelled, 1);
});

test("measure: sizes that make no sense fall back instead of making a broken box", async () => {
  for (const size of [{ width: 0, height: 0 }, { width: 640, height: 0 }, { width: 0, height: 360 }, { width: Number.NaN, height: 360 }, { width: 640, height: Number.POSITIVE_INFINITY }, { width: -1, height: 5 }]) {
    const { env } = fakeEnv("size", size);
    assert.deepEqual(await measureVideo(file(), env, 50), { ok: true, value: { ...FALLBACK_VIDEO_SIZE } }, JSON.stringify(size));
  }
});

test("measure: if no preview address can be made the video is still accepted at the usual shape", async () => {
  const { env, log } = fakeEnv("throws-on-url");
  assert.deepEqual(await measureVideo(file(), env, 50), { ok: true, value: { ...FALLBACK_VIDEO_SIZE } });
  assert.deepEqual(log.loads, []);
  assert.deepEqual(log.released, []);
});

test("measure: the fallback is a fresh object every time, on every path that uses it", async () => {
  const paths: Array<() => ReturnType<typeof fakeEnv>> = [() => fakeEnv("never"), () => fakeEnv("throws-on-url"), () => fakeEnv("size", { width: 0, height: 0 })];
  for (const make of paths) {
    const a = await measureVideo(file(), make().env, 10);
    const b = await measureVideo(file(), make().env, 10);
    assert.ok(a.ok && b.ok);
    if (a.ok && b.ok) {
      assert.notEqual(a.value, b.value);
      a.value.width = 1;
      assert.equal(FALLBACK_VIDEO_SIZE.width, 1920);
      assert.equal(b.value.width, 1920);
    }
  }
});

test("measure: the wait is cancelled as soon as the answer is in (no timer is left running)", async () => {
  const realClear = globalThis.clearTimeout;
  const cleared: unknown[] = [];
  globalThis.clearTimeout = ((t: Parameters<typeof clearTimeout>[0]) => { cleared.push(t); return realClear(t); }) as typeof clearTimeout;
  try {
    await measureVideo(file(), fakeEnv("size").env, 60_000);
    assert.equal(cleared.filter((t) => t !== undefined).length, 1);
    await measureVideo(file(), fakeEnv("error").env, 60_000);
    assert.equal(cleared.filter((t) => t !== undefined).length, 2);
  } finally {
    globalThis.clearTimeout = realClear;
  }
});

test("prepare: a good video is checked, measured, uploaded, and comes back with its id and size", async () => {
  const { env } = fakeEnv("size", { width: 1280, height: 720 });
  const order: string[] = [];
  const spy = (async () => { order.push("upload"); return new Response(JSON.stringify(created), { status: 201 }); }) as typeof fetch;
  const wrapped: VideoEnv = { ...env, loadMetadata: (u) => { order.push("measure"); return env.loadMetadata(u); } };
  assert.deepEqual(await prepareVideo(file(), { fetchFn: spy, env: wrapped, waitMs: 50 }), { ok: true, value: { id: ID, width: 1280, height: 720 } });
  assert.deepEqual(order, ["measure", "upload"]);
});

test("prepare: a file that cannot work, or that the browser cannot play, sends nothing", async () => {
  let sent = 0;
  const spy = (async () => { sent++; return new Response(JSON.stringify(created), { status: 201 }); }) as typeof fetch;
  const bad = fakeEnv("size");
  assert.deepEqual(await prepareVideo(file(0), { fetchFn: spy, env: bad.env }), { ok: false, error: MSG_EMPTY_FILE });
  assert.deepEqual(await prepareVideo(file(10, "image/png", "a.png"), { fetchFn: spy, env: bad.env }), { ok: false, error: MSG_VIDEO_TYPE });
  assert.deepEqual(bad.log.loads, [], "a refused file is not even opened");
  const unplayable = fakeEnv("error");
  assert.deepEqual(await prepareVideo(file(), { fetchFn: spy, env: unplayable.env, waitMs: 50 }), { ok: false, error: MSG_VIDEO_UNPLAYABLE });
  assert.equal(sent, 0);
});

test("prepare: when the upload fails the maker gets the reason and no size", async () => {
  const { env } = fakeEnv("size");
  assert.deepEqual(await prepareVideo(file(), { fetchFn: reply(400, { error: "This video uses a format many browsers cannot play (for example HEVC / H.265). Export it as an H.264 MP4 and try again." }), env, waitMs: 50 }), {
    ok: false,
    error: "This video uses a format many browsers cannot play (for example HEVC / H.265). Export it as an H.264 MP4 and try again.",
  });
});
