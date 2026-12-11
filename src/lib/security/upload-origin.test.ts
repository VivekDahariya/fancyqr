import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { contentSecurityPolicy, securityHeaders, uploadOriginFromEnv } from "./headers.ts";

const ORIGIN = "https://0123456789abcdef.r2.cloudflarestorage.com";
const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

test("upload origin: the storage address is allowed to be connected to and nothing else changes", () => {
  const plain = contentSecurityPolicy({ scriptInline: true });
  const withStorage = contentSecurityPolicy({ scriptInline: true, uploadOrigin: ORIGIN });
  assert.equal(directive(withStorage, "connect-src"), `connect-src 'self' ${ORIGIN}`);
  assert.equal(directive(plain, "connect-src"), "connect-src 'self'");
  const strip = (csp: string) => csp.split("; ").filter((d) => !d.startsWith("connect-src ")).join("; ");
  assert.equal(strip(withStorage), strip(plain), "every other directive is identical");
  for (const name of ["default-src", "script-src", "img-src", "media-src", "font-src", "frame-ancestors", "form-action"]) {
    assert.doesNotMatch(directive(withStorage, name), /https?:/, `${name} stays closed to the storage address`);
  }
});

test("upload origin: the production header carries it, the development ones do not", () => {
  const get = (list: { key: string; value: string }[], k: string) => list.find((h) => h.key === k)?.value ?? "";
  assert.match(get(securityHeaders({ production: true, scriptInline: true, uploadOrigin: ORIGIN }), "Content-Security-Policy"), new RegExp(`connect-src 'self' ${ORIGIN.replace(/\./g, "\\.")}`));
  assert.equal(get(securityHeaders({ production: false, scriptInline: true, uploadOrigin: ORIGIN }), "Content-Security-Policy"), "");
});

test("upload origin: it comes from R2_ENDPOINT, as an origin only, and bad or missing values mean no outside address", () => {
  assert.equal(uploadOriginFromEnv({ R2_ENDPOINT: ORIGIN }, true), ORIGIN);
  assert.equal(uploadOriginFromEnv({ R2_ENDPOINT: ` ${ORIGIN}/ ` }, true), ORIGIN);
  for (const bad of [undefined, "", "   ", "not a url", "http://x.example", `${ORIGIN}/bucket`, "https://u:p@x.example", "javascript:alert(1)", "https://*.example.com"]) {
    assert.equal(uploadOriginFromEnv({ R2_ENDPOINT: bad }, true), undefined, String(bad));
  }
  assert.equal(uploadOriginFromEnv({ R2_ENDPOINT: "http://127.0.0.1:9000" }, false), "http://127.0.0.1:9000");
  assert.equal(uploadOriginFromEnv({ R2_ENDPOINT: "http://127.0.0.1:9000" }, true), undefined);
  assert.doesNotMatch(String(uploadOriginFromEnv({ R2_ENDPOINT: ORIGIN, R2_SECRET_ACCESS_KEY: "SECRET" }, true)), /SECRET/);
});

test("upload origin: next.config.ts applies it from the environment", async () => {
  const text = await readFile("next.config.ts", "utf8");
  assert.match(text, /uploadOrigin: uploadOriginFromEnv\(process\.env, production\)/);
});
