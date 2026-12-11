import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEndpoint, storageConfigFromEnv } from "./config.ts";

const R2 = {
  R2_ENDPOINT: "https://0123456789abcdef.r2.cloudflarestorage.com",
  R2_BUCKET: "fancyqr-media",
  R2_ACCESS_KEY_ID: "AKID",
  R2_SECRET_ACCESS_KEY: "SECRET-VALUE-XYZ",
};

test("config: no storage variables means the local folder, and production refuses that", () => {
  assert.deepEqual(storageConfigFromEnv({}, false), { kind: "local", dir: undefined });
  assert.deepEqual(storageConfigFromEnv({ MEDIA_DIR: "/data/m" }, false), { kind: "local", dir: "/data/m" });
  assert.deepEqual(storageConfigFromEnv({ MEDIA_DIR: "/data/m" }, true), { kind: "local", dir: "/data/m" });
  assert.throws(() => storageConfigFromEnv({}, true), /In production, set the R2_ENDPOINT/);
  assert.throws(() => storageConfigFromEnv({ MEDIA_DIR: "   " }, true), /In production/);
});

test("config: all four R2 variables select R2, normalised", () => {
  const c = storageConfigFromEnv({ ...R2, R2_ENDPOINT: "  https://0123456789abcdef.r2.cloudflarestorage.com/ " }, true);
  assert.deepEqual(c, { kind: "r2", r2: { endpoint: "https://0123456789abcdef.r2.cloudflarestorage.com", bucket: "fancyqr-media", accessKeyId: "AKID", secretAccessKey: "SECRET-VALUE-XYZ" } });
});

test("config: a partly set R2 is an error that names what is missing and never prints a secret", () => {
  for (const missing of Object.keys(R2)) {
    const env = { ...R2, [missing]: "" };
    assert.throws(
      () => storageConfigFromEnv(env, true),
      (e: Error) => e.message.includes(missing) && !e.message.includes("SECRET-VALUE-XYZ") && !e.message.includes("AKID"),
      missing,
    );
  }
});

test("config: R2 together with MEDIA_DIR is ambiguous and refused", () => {
  assert.throws(() => storageConfigFromEnv({ ...R2, MEDIA_DIR: "/x" }, false), /not both/);
});

test("config: the bucket name is checked", () => {
  for (const bad of ["A", "ab", "Has-Upper", "-lead", "trail-", "has_underscore", "has space", "a".repeat(64), "x/y"]) {
    assert.throws(() => storageConfigFromEnv({ ...R2, R2_BUCKET: bad }, true), /R2_BUCKET/, bad);
  }
  for (const good of ["abc", "fancyqr-media", "a1b", "a".repeat(63)]) assert.doesNotThrow(() => storageConfigFromEnv({ ...R2, R2_BUCKET: good }, true), good);
});

test("config: the endpoint must be an https origin with no path, credentials or query", () => {
  for (const bad of ["", "not a url", "http://x.r2.cloudflarestorage.com", "ftp://x.example", "https://x.example/bucket", "https://u:p@x.example", "https://x.example/?a=1", "https://x.example/#h"]) {
    assert.throws(() => parseEndpoint(bad, true), /R2_ENDPOINT/, bad);
  }
  for (const bad of ["https://*.example.com", "https://a_b.example.com", "https://[2001:db8::1]", "https://-x.example", "https://x..example"]) {
    assert.throws(() => parseEndpoint(bad, true), /R2_ENDPOINT/, bad);
  }
  assert.equal(parseEndpoint("https://x.example", true), "https://x.example");
  assert.equal(parseEndpoint("https://x.example:8443/", true), "https://x.example:8443");
});

test("config: plain http is allowed only for a loopback address and never in production", () => {
  assert.equal(parseEndpoint("http://127.0.0.1:9000", false), "http://127.0.0.1:9000");
  assert.equal(parseEndpoint("http://localhost:9000", false), "http://localhost:9000");
  assert.throws(() => parseEndpoint("http://127.0.0.1:9000", true), /https/);
  assert.throws(() => parseEndpoint("http://192.168.1.5:9000", false), /https/);
  assert.throws(() => parseEndpoint("http://example.com", false), /https/);
});
