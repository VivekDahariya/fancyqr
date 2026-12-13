import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { serveStoredFile } from "../media/serve.ts";
import { createR2Storage } from "./r2.ts";
import { startFakeS3, type FakeS3 } from "./test-s3.ts";
import type { Storage } from "./types.ts";

let fake: FakeS3;
let storage: Storage;
const KEY = "0a1b2c3d-0000-4000-8000-000000000001.png";

before(async () => {
  fake = await startFakeS3();
  storage = createR2Storage({ endpoint: fake.endpoint, bucket: fake.bucket, accessKeyId: fake.accessKeyId, secretAccessKey: fake.secretAccessKey });
});
after(async () => {
  await fake.close();
});
beforeEach(() => {
  fake.objects.clear();
  fake.requests.length = 0;
  fake.failNext(0, 500);
  fake.ignoreRange = false;
});

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) % 256);
async function readAll(stream: ReadableStream<Uint8Array> | null): Promise<Uint8Array> {
  assert.ok(stream, "expected a stream");
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const presign = (key = KEY, size = 10, contentType = "image/png", expiresSec = 600) => storage.presignUpload!(key, { size, contentType, expiresSec });

test("r2: put, stat and read give back the exact bytes, and every request carried a valid signature", async () => {
  const data = bytes(70_000);
  await storage.put(KEY, data);
  assert.deepEqual(await storage.stat(KEY), { size: 70_000 });
  assert.deepEqual(await readAll(await storage.read(KEY)), data);
  assert.ok(fake.requests.length >= 3);
  assert.ok(fake.requests.every((r) => r.accepted && r.mode === "header"), JSON.stringify(fake.requests));
});

test("r2: a file that is not there is null, and deleting it is not an error", async () => {
  assert.equal(await storage.stat(KEY), null);
  assert.equal(await storage.read(KEY), null);
  await storage.remove(KEY);
  fake.failNext(1, 404);
  await storage.remove(KEY); // a bucket that answers "no such file" to a delete is also fine
  fake.failNext(1, 403);
  await assert.rejects(() => storage.remove(KEY), /HTTP 403/, "any other refusal is an error");
});

test("r2: put replaces and remove deletes", async () => {
  await storage.put(KEY, bytes(10));
  await storage.put(KEY, bytes(20));
  assert.deepEqual(await storage.stat(KEY), { size: 20 });
  await storage.remove(KEY);
  assert.equal(await storage.stat(KEY), null);
  assert.equal(fake.objects.size, 0);
});

test("r2: byte ranges are exact, the end is clamped, and a start beyond the file is a RangeError", async () => {
  const data = bytes(1000);
  await storage.put(KEY, data);
  assert.deepEqual(await readAll(await storage.read(KEY, { start: 10, end: 19 })), data.subarray(10, 20));
  assert.deepEqual(await readAll(await storage.read(KEY, { start: 990, end: 5000 })), data.subarray(990));
  assert.deepEqual(await readAll(await storage.read(KEY, { start: 0, end: 0 })), data.subarray(0, 1));
  await assert.rejects(() => storage.read(KEY, { start: 1000, end: 1001 }), RangeError);
  for (const bad of [{ start: -1, end: 5 }, { start: 5, end: 4 }, { start: 1.5, end: 9 }, { start: 0, end: Number.NaN }]) {
    await assert.rejects(() => storage.read(KEY, bad), RangeError, JSON.stringify(bad));
  }
  assert.equal(await storage.read("0a1b2c3d-0000-4000-8000-000000000002.png", { start: 0, end: 5 }), null);
});

test("r2: a bucket that ignores the range is an error, never the whole file passed off as the part", async () => {
  await storage.put(KEY, bytes(1000));
  fake.ignoreRange = true;
  await assert.rejects(() => storage.read(KEY, { start: 10, end: 19 }), /did not honour the byte range/);
  assert.equal((await readAll(await storage.read(KEY))).length, 1000, "a read without a range is unaffected");
});

test("r2: an invalid key is refused before any request is made", async () => {
  for (const key of ["", "../x", "a/b", ".hidden", "a b", "x".repeat(121), "é.png"]) {
    await assert.rejects(() => storage.put(key, bytes(1)), /Invalid storage key/, key);
    await assert.rejects(() => storage.stat(key), /Invalid storage key/, key);
    await assert.rejects(() => storage.read(key), /Invalid storage key/, key);
    await assert.rejects(() => storage.remove(key), /Invalid storage key/, key);
    await assert.rejects(() => presign(key), /Invalid storage key/, key);
  }
  assert.equal(fake.requests.length, 0);
});

test("r2: a wrong secret is refused by the bucket, and the error says nothing secret", async () => {
  const wrong = createR2Storage({ endpoint: fake.endpoint, bucket: fake.bucket, accessKeyId: fake.accessKeyId, secretAccessKey: "not-the-secret-0123456789abcdefghij" });
  await assert.rejects(
    () => wrong.put(KEY, bytes(5)),
    (e: Error) => /HTTP 403/.test(e.message) && !e.message.includes(fake.secretAccessKey),
  );
  assert.equal(fake.objects.size, 0);
});

test("r2: a server error is retried a couple of times, then reported", async () => {
  fake.failNext(1, 503);
  await storage.put(KEY, bytes(5)); // one hiccup is absorbed
  assert.deepEqual(await storage.stat(KEY), { size: 5 });
  fake.requests.length = 0;
  fake.failNext(50, 500);
  await assert.rejects(() => storage.put(KEY, bytes(5)), /HTTP 500/);
  assert.equal(fake.requests.length, 3, "one try and two retries, not ten");
});

/** What Next.js does to a fetch(Request): the body becomes a stream, sent chunked, with no Content-Length. */
function withStreamingRequestBodies<T>(run: () => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input instanceof Request && input.body !== null) {
      return realFetch(input.url, { method: input.method, headers: input.headers, body: input.clone().body, duplex: "half" } as RequestInit);
    }
    return realFetch(input, init);
  }) as typeof fetch;
  return run().finally(() => {
    globalThis.fetch = realFetch;
  });
}

test("r2: a write always carries its length, even where fetch turns a Request body into a stream (storage answers HTTP 411 otherwise)", async () => {
  const data = bytes(70_000);
  await withStreamingRequestBodies(async () => {
    await storage.put(KEY, data);
    assert.deepEqual(await readAll(await storage.read(KEY)), data);
  });
  assert.ok(fake.requests.filter((r) => r.method === "PUT").every((r) => r.accepted && r.mode === "header"), JSON.stringify(fake.requests));
});

test("r2: the fake storage really refuses a write without a length (so the test above can fail)", async () => {
  const signed = await new (await import("aws4fetch")).AwsClient({ accessKeyId: fake.accessKeyId, secretAccessKey: fake.secretAccessKey, service: "s3", region: "auto" }).sign(`${fake.endpoint}/${fake.bucket}/${KEY}`, { method: "PUT", body: bytes(10) as BodyInit });
  const res = await fetch(signed.url, { method: "PUT", headers: signed.headers, body: new Blob([bytes(10) as BlobPart]).stream(), duplex: "half" } as RequestInit);
  assert.equal(res.status, 411);
  await res.text();
  assert.equal(fake.objects.size, 0);
});

test("r2: a write is still retried a couple of times through the same path, and an empty file is stored", async () => {
  fake.requests.length = 0;
  fake.failNext(2, 503);
  await withStreamingRequestBodies(() => storage.put(KEY, bytes(5)));
  assert.equal(fake.requests.filter((r) => r.method === "PUT").length, 3, "two failures and then the write");
  assert.deepEqual(await storage.stat(KEY), { size: 5 });
  await storage.put(KEY, new Uint8Array(0));
  assert.deepEqual(await storage.stat(KEY), { size: 0 });
});

test("r2: a file served through serveStoredFile honours Range exactly", async () => {
  const data = bytes(500);
  await storage.put(KEY, data);
  const res = await serveStoredFile(storage, KEY, "image/png", "bytes=100-199");
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 100-199/500");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), data.subarray(100, 200));
  assert.equal((await serveStoredFile(storage, KEY, "image/png", "bytes=900-")).status, 416);
  assert.equal((await serveStoredFile(storage, "0a1b2c3d-0000-4000-8000-000000000003.png", "image/png", null)).status, 404);
});

test("r2 presign: the signed address accepts exactly the promised upload", async () => {
  const target = await presign(KEY, 10, "image/png");
  assert.equal(target.method, "PUT");
  assert.deepEqual(target.headers, { "Content-Type": "image/png" });
  const u = new URL(target.url);
  assert.equal(u.origin, fake.endpoint);
  assert.equal(u.pathname, `/${fake.bucket}/${KEY}`);
  assert.equal(u.searchParams.get("X-Amz-Expires"), "600");
  assert.equal(u.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host");
  assert.ok(!target.url.includes(fake.secretAccessKey), "the secret must never be in the address");
  const body = bytes(10);
  const res = await fetch(target.url, { method: "PUT", headers: target.headers, body });
  assert.equal(res.status, 200);
  assert.deepEqual(new Uint8Array(fake.objects.get(KEY)!.data), body);
  assert.equal(fake.objects.get(KEY)!.contentType, "image/png");
  assert.equal(fake.requests.at(-1)!.mode, "query");
});

test("r2 presign: any other size, type, key or method is refused by the bucket", async () => {
  const target = await presign(KEY, 10, "image/png");
  const put = (url: string, init: RequestInit) => fetch(url, init).then((r) => r.status);
  assert.equal(await put(target.url, { method: "PUT", headers: target.headers, body: bytes(11) }), 403, "bigger");
  assert.equal(await put(target.url, { method: "PUT", headers: target.headers, body: bytes(9) }), 403, "smaller");
  assert.equal(await put(target.url, { method: "PUT", headers: { "Content-Type": "text/html" }, body: bytes(10) }), 403, "other type");
  assert.equal(await put(target.url, { method: "PUT", body: bytes(10) }), 403, "no type");
  const other = target.url.replace(KEY, "0a1b2c3d-0000-4000-8000-000000000099.png");
  assert.equal(await put(other, { method: "PUT", headers: target.headers, body: bytes(10) }), 403, "other key");
  assert.equal(await put(target.url, { method: "GET" }), 403, "read with an upload address");
  assert.equal(await put(target.url, { method: "DELETE" }), 403, "delete with an upload address");
  assert.equal(await put(target.url.replace(/X-Amz-Signature=[0-9a-f]{64}/, `X-Amz-Signature=${"0".repeat(64)}`), { method: "PUT", headers: target.headers, body: bytes(10) }), 403, "bad signature");
  assert.equal(fake.objects.size, 0, "nothing was stored by a refused request");
});

test("r2 presign: the address stops working after it expires", async () => {
  const target = await presign(KEY, 4, "image/png", 60);
  fake.advanceClock(30);
  assert.equal((await fetch(target.url, { method: "PUT", headers: target.headers, body: bytes(4) })).status, 200);
  fake.objects.clear();
  fake.advanceClock(31);
  assert.equal((await fetch(target.url, { method: "PUT", headers: target.headers, body: bytes(4) })).status, 403);
  assert.equal(fake.objects.size, 0);
});

test("r2 presign: sizes, types and lifetimes outside the rules are refused", async () => {
  for (const size of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(() => presign(KEY, size), /size/, String(size));
  for (const type of ["", "image", "image/png; charset=x", "IMAGE/PNG", "image/png\r\nX: y", "/png"]) await assert.rejects(() => presign(KEY, 10, type), /content type/, type);
  for (const sec of [0, -5, 3601, 1.5, Number.NaN]) await assert.rejects(() => presign(KEY, 10, "image/png", sec), /expiry/, String(sec));
  await presign(KEY, 10, "video/mp4", 3600);
  await presign(KEY, 10, "video/webm", 1);
  assert.equal(fake.requests.length, 0, "making an address needs no request");
});

test("r2: the server picks R2 from the environment, and the example environment file documents every variable", async () => {
  const { readFile } = await import("node:fs/promises");
  const { R2_VARS } = await import("./config.ts");
  const index = await readFile("src/lib/storage/index.ts", "utf8");
  assert.match(index, /storageConfigFromEnv\(process\.env,/);
  assert.match(index, /createR2Storage\(config\.r2\)/);
  const example = await readFile(".env.example", "utf8");
  for (const name of R2_VARS) assert.match(example, new RegExp(`^${name}=`, "m"), name);
});
