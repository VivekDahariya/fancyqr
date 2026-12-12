import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalStorage } from "./local.ts";
import { isValidKey, type Storage } from "./types.ts";

let dir: string;
let outside: string;
let storage: Storage;

before(async () => {
  const base = await mkdtemp(join(tmpdir(), "fancyqr-storage-"));
  dir = join(base, "media");
  outside = join(base, "secret.txt");
  await writeFile(outside, "do not read me");
  storage = createLocalStorage(dir);
});
after(async () => {
  await rm(join(dir, ".."), { recursive: true, force: true });
});

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) % 256);
async function readAll(stream: ReadableStream<Uint8Array> | null): Promise<Uint8Array> {
  assert.ok(stream, "expected a stream");
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

test("storage: put then read gives back the exact bytes, and stat gives the size", async () => {
  const data = bytes(100_000);
  await storage.put("file-1", data);
  assert.deepEqual(await storage.stat("file-1"), { size: 100_000 });
  assert.deepEqual(await readAll(await storage.read("file-1")), data);
});

test("storage: an empty file round-trips", async () => {
  await storage.put("empty", new Uint8Array(0));
  assert.deepEqual(await storage.stat("empty"), { size: 0 });
  assert.equal((await readAll(await storage.read("empty"))).length, 0);
});

test("storage: a missing file is null, never an error", async () => {
  assert.equal(await storage.stat("nope"), null);
  assert.equal(await storage.read("nope"), null);
  assert.equal(await storage.read("nope", { start: 0, end: 10 }), null);
});

test("storage: put replaces an existing file completely", async () => {
  await storage.put("replace", bytes(1000));
  await storage.put("replace", bytes(10));
  assert.deepEqual(await storage.stat("replace"), { size: 10 });
  assert.deepEqual(await readAll(await storage.read("replace")), bytes(10));
});

test("storage: byte ranges are inclusive, and the end is clamped to the file", async () => {
  const data = bytes(1000);
  await storage.put("range", data);
  assert.deepEqual(await readAll(await storage.read("range", { start: 0, end: 0 })), data.slice(0, 1));
  assert.deepEqual(await readAll(await storage.read("range", { start: 10, end: 19 })), data.slice(10, 20));
  assert.deepEqual(await readAll(await storage.read("range", { start: 990, end: 999 })), data.slice(990));
  assert.deepEqual(await readAll(await storage.read("range", { start: 990, end: 5_000_000 })), data.slice(990), "end clamped");
});

test("storage: invalid ranges throw RangeError", async () => {
  await storage.put("range2", bytes(100));
  for (const r of [{ start: 100, end: 120 }, { start: 5, end: 4 }, { start: -1, end: 4 }, { start: 1.5, end: 4 }, { start: 0, end: Number.NaN }]) {
    await assert.rejects(() => storage.read("range2", r), RangeError, JSON.stringify(r));
  }
});

test("storage: remove deletes the file, and removing a missing file is fine", async () => {
  await storage.put("gone", bytes(5));
  await storage.remove("gone");
  assert.equal(await storage.stat("gone"), null);
  await storage.remove("gone");
  await storage.remove("never-existed");
});

test("storage: keys that could leave the folder or hide are refused by every operation", async () => {
  const evil = ["../secret.txt", "..", ".", ".hidden", "a/b", "/etc/passwd", "a\\b", "", " ", "a b", "x".repeat(121), "a\u0000b", "..%2f", "%2e%2e"];
  for (const key of evil) {
    assert.equal(isValidKey(key), false, JSON.stringify(key));
    await assert.rejects(() => storage.put(key, bytes(3)), /Invalid storage key/, `put ${JSON.stringify(key)}`);
    await assert.rejects(() => storage.stat(key), /Invalid storage key/);
    await assert.rejects(() => storage.read(key), /Invalid storage key/);
    await assert.rejects(() => storage.remove(key), /Invalid storage key/);
  }
  for (const key of [5, null, undefined, {}] as unknown[]) {
    await assert.rejects(() => storage.stat(key as string), /Invalid storage key/);
  }
  // nothing outside the folder was touched or created
  assert.equal(await (async () => (await import("node:fs/promises")).readFile(outside, "utf8"))(), "do not read me");
});

test("storage: ordinary generated keys are accepted", () => {
  for (const key of ["11111111-1111-4111-8111-111111111111", "a", "file.mp4", "A_b-c.d", "x".repeat(120)]) assert.equal(isValidKey(key), true, key);
});

test("storage: a failed write leaves no partial or temporary file behind", async () => {
  const clean = createLocalStorage(join(dir, "..", "failing"));
  await mkdir(join(dir, "..", "failing"), { recursive: true });
  // a directory occupies the target name, so the final rename must fail
  await mkdir(join(dir, "..", "failing", "taken"));
  await assert.rejects(() => clean.put("taken", bytes(10)));
  const left = await readdir(join(dir, "..", "failing"));
  assert.deepEqual(left, ["taken"], "no .tmp- file may remain");
  assert.equal(await clean.stat("taken"), null, "a directory is not a file");
});

test("storage: no temporary files remain after normal writes", async () => {
  for (let i = 0; i < 5; i++) await storage.put(`tmpcheck-${i}`, bytes(50));
  const names = await readdir(dir);
  assert.equal(names.filter((n) => n.startsWith(".")).length, 0);
});

test("storage: concurrent writers to different keys do not interfere", async () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ key: `par-${i}`, data: bytes(1000 + i) }));
  await Promise.all(items.map((it) => storage.put(it.key, it.data)));
  for (const it of items) assert.deepEqual(await readAll(await storage.read(it.key)), it.data);
});

test("storage: a big file and a range inside it still come back byte for byte, in several pieces", async () => {
  const data = bytes(3 * 1024 * 1024 + 123);
  await storage.put("aa".padEnd(32, "0") + ".mp4", data);
  const key = "aa".padEnd(32, "0") + ".mp4";
  assert.deepEqual(await readAll(await storage.read(key)), data);
  assert.deepEqual(await readAll(await storage.read(key, { start: 1_000_000, end: 2_500_000 })), data.slice(1_000_000, 2_500_001));
  const reader = (await storage.read(key))!.getReader();
  let pieces = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) pieces++;
  assert.ok(pieces > 1, "a big file is not one single piece");
});

test("storage: a reader that leaves while more is being read causes no error anywhere, whenever it leaves", async () => {
  // This is what a browser does when a viewer skips ahead in a video or closes the page. It used to throw
  // "Controller is already closed" out of Node's own stream adapter, where no one could catch it.
  const key = "bb".padEnd(32, "0") + ".mp4";
  await storage.put(key, bytes(4 * 1024 * 1024));
  const uncaught: unknown[] = [];
  const onUncaught = (e: unknown) => uncaught.push(e);
  process.on("uncaughtException", onUncaught);
  try {
    for (const wait of [0, 5, 30]) {
      for (let i = 0; i < 25; i++) {
        const reader = (await storage.read(key, i % 2 ? { start: 1000, end: 3_000_000 } : undefined))!.getReader();
        await reader.read();
        await new Promise((r) => setTimeout(r, wait));
        const more = reader.read(); // asks for more...
        const gone = reader.cancel(); // ...and leaves in the same moment
        await Promise.allSettled([more, gone]);
      }
    }
    for (let i = 0; i < 25; i++) await (await storage.read(key))!.cancel(); // leaves before reading anything
    await new Promise((r) => setTimeout(r, 200));
  } finally {
    process.off("uncaughtException", onUncaught);
  }
  assert.deepEqual(uncaught.map(String), []);
});

test("storage: files are not turned into streams with Node's push-style adapter", async () => {
  const src = await (await import("node:fs/promises")).readFile(new URL("./local.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /Readable\.toWeb\(/);
});
