import "server-only";
import { createLocalStorage } from "./local.ts";
import type { Storage } from "./types.ts";

const LOCAL_DIR = "./data/media";
const globalForStorage = globalThis as unknown as { __fancyqrStorage?: Storage };

/** One shared storage per server process. Only the local folder exists so far. */
export function getStorage(): Storage {
  if (!globalForStorage.__fancyqrStorage) {
    const dir = process.env.MEDIA_DIR;
    if (!dir && process.env.NODE_ENV === "production") {
      // A production host's disk is usually temporary: refuse to start silently losing uploads.
      throw new Error("MEDIA_DIR must be set in production (a hosted storage provider replaces this at deploy time)");
    }
    globalForStorage.__fancyqrStorage = createLocalStorage(dir ?? LOCAL_DIR);
  }
  return globalForStorage.__fancyqrStorage;
}
