// Which storage the server uses, decided from environment variables. Pure, so every rule can be tested.

export type R2Config = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };

export type StorageConfig = { kind: "r2"; r2: R2Config } | { kind: "local"; dir: string | undefined };

export const R2_VARS = ["R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;

const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Plain host names and IPv4 addresses only: no wildcards, underscores or anything else that could mean more than one site in a policy. */
const HOST_NAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i;

/** The origin of an R2 endpoint, or a throw saying what is wrong. Plain http is allowed only for a loopback address outside production. */
export function parseEndpoint(raw: string, production: boolean): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("R2_ENDPOINT is not a valid URL (expected https://<account id>.r2.cloudflarestorage.com)");
  }
  if (!HOST_NAME.test(url.hostname) && !LOOPBACK.has(url.hostname)) throw new Error("R2_ENDPOINT must be a plain host name");
  const loopback = LOOPBACK.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback && !production)) {
    throw new Error("R2_ENDPOINT must start with https://");
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("R2_ENDPOINT must be only the address, with no path (do not add the bucket name to it)");
  }
  return url.origin;
}

/** Throws a message naming the problem; never includes a secret value. */
export function storageConfigFromEnv(env: Readonly<Record<string, string | undefined>>, production: boolean): StorageConfig {
  const value = (name: string) => (env[name] ?? "").trim();
  const set = R2_VARS.filter((n) => value(n) !== "");
  if (set.length === 0) {
    const dir = value("MEDIA_DIR");
    if (dir === "" && production) {
      // A production host's disk is usually temporary: refuse to start silently losing uploads.
      throw new Error("In production, set the R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY variables (or MEDIA_DIR for a disk that lasts)");
    }
    return { kind: "local", dir: dir === "" ? undefined : dir };
  }
  const missing = R2_VARS.filter((n) => value(n) === "");
  if (missing.length > 0) throw new Error(`R2 is only partly configured; also set: ${missing.join(", ")}`);
  if (value("MEDIA_DIR") !== "") throw new Error("Set either the R2_* variables or MEDIA_DIR, not both");
  const bucket = value("R2_BUCKET");
  if (!BUCKET.test(bucket)) throw new Error("R2_BUCKET is not a valid bucket name (3-63 lowercase letters, digits or hyphens)");
  return {
    kind: "r2",
    r2: { endpoint: parseEndpoint(value("R2_ENDPOINT"), production), bucket, accessKeyId: value("R2_ACCESS_KEY_ID"), secretAccessKey: value("R2_SECRET_ACCESS_KEY") },
  };
}
