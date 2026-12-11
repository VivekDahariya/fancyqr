import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchStorageUsage } from "./client-usage.ts";

const reply = (status: number, body: unknown) => (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as typeof fetch;
const good = { used: 6000, unused: 5000, cap: 157286400 };

test("client usage: a good answer is passed on as numbers", async () => {
  assert.deepEqual(await fetchStorageUsage(reply(200, good)), good);
  assert.deepEqual(await fetchStorageUsage(reply(200, { used: 0, unused: 0, cap: 1 })), { used: 0, unused: 0, cap: 1 });
});

test("client usage: it asks the usage address, same origin, never from a cache", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const spy = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify(good), { status: 200 }); }) as unknown as typeof fetch;
  await fetchStorageUsage(spy);
  const s = seen as unknown as { url: string; init: RequestInit };
  assert.equal(s.url, "/api/media/usage");
  assert.equal(s.init.credentials, "same-origin");
  assert.equal(s.init.cache, "no-store");
  assert.equal(s.init.method, undefined, "a plain read");
});

test("client usage: anything but a clean answer gives null, never an exception", async () => {
  for (const status of [301, 401, 403, 404, 429, 500]) assert.equal(await fetchStorageUsage(reply(status, good)), null, String(status));
  assert.equal(await fetchStorageUsage((async () => { throw new TypeError("offline"); }) as typeof fetch), null);
  assert.equal(await fetchStorageUsage(reply(200, "<html>")), null);
  assert.equal(await fetchStorageUsage(reply(200, "null")), null);
  assert.equal(await fetchStorageUsage(reply(200, "[]")), null);
});

test("client usage: numbers that cannot be right are not shown", async () => {
  for (const body of [
    { used: -1, unused: 0, cap: 100 },
    { used: 1.5, unused: 0, cap: 100 },
    { used: "5", unused: 0, cap: 100 },
    { used: 5, unused: 6, cap: 100 },
    { used: 5, unused: 0, cap: 0 },
    { used: 5, unused: 0 },
    { used: null, unused: null, cap: null },
    { used: Number.MAX_SAFE_INTEGER + 2, unused: 0, cap: 100 },
  ]) assert.equal(await fetchStorageUsage(reply(200, body)), null, JSON.stringify(body));
});
