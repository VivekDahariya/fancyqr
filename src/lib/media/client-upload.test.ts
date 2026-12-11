import { test } from "node:test";
import assert from "node:assert/strict";
import { MEDIA_LIMITS } from "./config.ts";
import { checkPictureFile, MSG_UPLOAD_FAILED, MSG_UPLOAD_LOGIN, MSG_UPLOAD_NETWORK, PICTURE_ACCEPT, uploadPicture } from "./client-upload.ts";
import { MSG_EMPTY_FILE, MSG_IMAGE_TOO_BIG, MSG_IMAGE_TYPE } from "./messages.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const file = (bytes = 10, type = "image/jpeg", name = "a.jpg") => new File([new Uint8Array(bytes)], name, { type });
const reply = (status: number, body: unknown) => (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as typeof fetch;

test("client upload: files that cannot work are refused before anything is sent", async () => {
  let sent = 0;
  const spy = (async () => { sent++; return new Response("{}", { status: 201 }); }) as typeof fetch;
  assert.deepEqual(await uploadPicture(file(0), spy), { ok: false, error: MSG_EMPTY_FILE });
  assert.deepEqual(await uploadPicture(file(MEDIA_LIMITS.imageBytes + 1), spy), { ok: false, error: MSG_IMAGE_TOO_BIG });
  assert.deepEqual(await uploadPicture(file(10, "image/gif", "a.gif"), spy), { ok: false, error: MSG_IMAGE_TYPE });
  assert.deepEqual(await uploadPicture(file(10, "image/svg+xml", "a.svg"), spy), { ok: false, error: MSG_IMAGE_TYPE });
  assert.deepEqual(await uploadPicture(file(10, "application/pdf", "a.pdf"), spy), { ok: false, error: MSG_IMAGE_TYPE });
  assert.equal(sent, 0);
});

test("client upload: the exact limit and every allowed type are sent; an unknown type is left to the server", () => {
  assert.equal(checkPictureFile({ size: MEDIA_LIMITS.imageBytes, type: "image/png" }), null);
  for (const t of PICTURE_ACCEPT.split(",")) assert.equal(checkPictureFile({ size: 5, type: t }), null, t);
  assert.equal(checkPictureFile({ size: 5, type: "" }), null);
});

test("client upload: a good answer gives the new picture's id and size", async () => {
  const r = await uploadPicture(file(), reply(201, { id: ID, kind: "image", mime: "image/jpeg", bytes: 10, width: 300, height: 200 }));
  assert.deepEqual(r, { ok: true, value: { id: ID, width: 300, height: 200 } });
});

test("client upload: it posts the file as the 'file' field to /api/media, same origin", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const spy = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ id: ID, width: 1, height: 1 }), { status: 201 }); }) as unknown as typeof fetch;
  await uploadPicture(file(10, "image/png", "p.png"), spy);
  assert.ok(seen);
  const s = seen as { url: string; init: RequestInit };
  assert.equal(s.url, "/api/media");
  assert.equal(s.init.method, "POST");
  assert.equal(s.init.credentials, "same-origin");
  const sent = (s.init.body as FormData).get("file");
  assert.ok(sent instanceof File);
  assert.equal((sent as File).name, "p.png");
});

test("client upload: the server's own message is shown when it gave one", async () => {
  assert.deepEqual(await uploadPicture(file(), reply(400, { error: "That picture could not be read." })), { ok: false, error: "That picture could not be read." });
  assert.deepEqual(await uploadPicture(file(), reply(429, { error: "Too many uploads. Wait a moment and try again." })), { ok: false, error: "Too many uploads. Wait a moment and try again." });
});

test("client upload: other failures get plain words", async () => {
  assert.deepEqual(await uploadPicture(file(), reply(401, {})), { ok: false, error: MSG_UPLOAD_LOGIN });
  assert.deepEqual(await uploadPicture(file(), reply(500, "<html>boom</html>")), { ok: false, error: MSG_UPLOAD_FAILED });
  assert.deepEqual(await uploadPicture(file(), reply(413, "")), { ok: false, error: MSG_UPLOAD_FAILED });
  const down = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
  assert.deepEqual(await uploadPicture(file(), down), { ok: false, error: MSG_UPLOAD_NETWORK });
});

test("client upload: a success answer that does not look right is not trusted", async () => {
  for (const body of [{}, { id: "nope", width: 1, height: 1 }, { id: ID, width: 0, height: 5 }, { id: ID, width: 1.5, height: 5 }, { id: ID, width: "3", height: 5 }, { id: ID, width: -1, height: 5 }, "not json", null]) {
    assert.deepEqual(await uploadPicture(file(), reply(201, body as never)), { ok: false, error: MSG_UPLOAD_FAILED }, JSON.stringify(body));
  }
});

test("client upload: a huge or odd error message from the server is not displayed", async () => {
  assert.deepEqual(await uploadPicture(file(), reply(400, { error: "x".repeat(5000) })), { ok: false, error: MSG_UPLOAD_FAILED });
  assert.deepEqual(await uploadPicture(file(), reply(400, { error: 42 })), { ok: false, error: MSG_UPLOAD_FAILED });
  assert.deepEqual(await uploadPicture(file(), reply(400, { error: "" })), { ok: false, error: MSG_UPLOAD_FAILED });
});
