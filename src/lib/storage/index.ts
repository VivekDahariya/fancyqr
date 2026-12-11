import "server-only";
import { storageConfigFromEnv } from "./config.ts";
import { createLocalStorage } from "./local.ts";
import { createR2Storage } from "./r2.ts";
import type { Storage } from "./types.ts";

const LOCAL_DIR = "./data/media";
const globalForStorage = globalThis as unknown as { __fancyqrStorage?: Storage };

/** One shared storage per server process: a Cloudflare R2 bucket when the R2_* variables are set, otherwise a local folder. */
export function getStorage(): Storage {
  if (!globalForStorage.__fancyqrStorage) {
    const config = storageConfigFromEnv(process.env, process.env.NODE_ENV === "production");
    globalForStorage.__fancyqrStorage = config.kind === "r2" ? createR2Storage(config.r2) : createLocalStorage(config.dir ?? LOCAL_DIR);
  }
  return globalForStorage.__fancyqrStorage;
}
