import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { isValidKey, type Storage } from "./types.ts";

/** Files in one folder on this machine. Used for development and tests. */
export function createLocalStorage(rootDir: string): Storage {
  const root = resolve(rootDir);

  function pathFor(key: string): string {
    if (!isValidKey(key)) throw new Error("Invalid storage key.");
    const full = resolve(root, key);
    // Belt and braces on top of the key pattern: the file must sit directly inside the root.
    if (!full.startsWith(root + sep)) throw new Error("Invalid storage key.");
    return full;
  }

  async function sizeOf(path: string): Promise<number | null> {
    try {
      const s = await stat(path);
      return s.isFile() ? s.size : null;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  return {
    async put(key, data) {
      const path = pathFor(key);
      await mkdir(root, { recursive: true });
      // Write beside the target under a name no key can have (keys never start with "."), then rename:
      // a reader sees the old file or the whole new one, never half of it.
      const tmp = join(root, `.tmp-${randomBytes(8).toString("hex")}`);
      try {
        await writeFile(tmp, data, { flag: "wx" });
        await rename(tmp, path);
      } catch (e) {
        await rm(tmp, { force: true });
        throw e;
      }
    },

    async stat(key) {
      const size = await sizeOf(pathFor(key));
      return size === null ? null : { size };
    },

    async read(key, range) {
      const path = pathFor(key);
      const size = await sizeOf(path);
      if (size === null) return null;
      if (range === undefined) return Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>;
      const { start } = range;
      if (!Number.isInteger(start) || !Number.isInteger(range.end) || start < 0 || range.end < start) {
        throw new RangeError("Invalid byte range.");
      }
      if (start >= size) throw new RangeError("Range starts beyond the end of the file.");
      const end = Math.min(range.end, size - 1);
      return Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>;
    },

    async remove(key) {
      await rm(pathFor(key), { force: true });
    },
  };
}
