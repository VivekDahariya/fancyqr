import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PERMISSIONS_POLICY, contentSecurityPolicy, securityHeaders } from "./headers.ts";

const get = (list: { key: string; value: string }[], key: string) => list.find((h) => h.key === key)?.value;

test("security headers: the production list has the policy, HTTPS-only and the framing and sniffing protections", () => {
  const list = securityHeaders({ production: true, scriptInline: true });
  for (const key of ["Content-Security-Policy", "Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy", "Cross-Origin-Opener-Policy"]) {
    assert.ok(get(list, key), key);
  }
  assert.equal(get(list, "X-Content-Type-Options"), "nosniff");
  assert.equal(get(list, "X-Frame-Options"), "DENY");
  assert.equal(get(list, "Referrer-Policy"), "no-referrer");
  assert.match(String(get(list, "Strict-Transport-Security")), /max-age=\d{8,}/);
  assert.equal(new Set(list.map((h) => h.key)).size, list.length, "no header is listed twice");
});

test("security headers: on a developer's machine only the harmless ones are sent, so the framework's tools keep working", () => {
  const list = securityHeaders({ production: false, scriptInline: true });
  assert.equal(get(list, "Content-Security-Policy"), undefined);
  assert.equal(get(list, "Strict-Transport-Security"), undefined);
  assert.ok(get(list, "X-Content-Type-Options"));
});

test("policy: nothing can be loaded from another site, and nothing can frame or redirect the page", () => {
  const csp = contentSecurityPolicy({ scriptInline: true });
  const dir = (name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";
  assert.equal(dir("default-src"), "default-src 'self'");
  for (const name of ["script-src", "style-src", "img-src", "media-src", "font-src", "connect-src", "worker-src"]) {
    assert.doesNotMatch(dir(name), /https?:|\*/, `${name} has no outside address or wildcard`);
    assert.match(dir(name), /'self'/, name);
  }
  assert.equal(dir("object-src"), "object-src 'none'");
  assert.equal(dir("frame-ancestors"), "frame-ancestors 'none'");
  assert.equal(dir("base-uri"), "base-uri 'self'");
  assert.equal(dir("form-action"), "form-action 'self'");
  assert.doesNotMatch(csp, /unsafe-eval/, "no eval");
});

test("policy: inline scripts are allowed only when asked for, and nothing else gets 'unsafe-inline' except styles", () => {
  const off = contentSecurityPolicy({ scriptInline: false });
  const on = contentSecurityPolicy({ scriptInline: true });
  assert.doesNotMatch(off.split("; ").find((d) => d.startsWith("script-src"))!, /unsafe-inline/);
  assert.match(on.split("; ").find((d) => d.startsWith("script-src"))!, /unsafe-inline/);
  const others = on.split("; ").filter((d) => !d.startsWith("script-src") && !d.startsWith("style-src"));
  assert.ok(others.every((d) => !d.includes("unsafe-inline")));
});

test("policy: blob: is allowed only for pictures and videos, never for scripts or connections", () => {
  const dirs = contentSecurityPolicy({ scriptInline: true }).split("; ");
  const withBlob = dirs.filter((d) => d.includes("blob:")).map((d) => d.split(" ")[0]).sort();
  assert.deepEqual(withBlob, ["img-src", "media-src"]);
});

test("permissions: the camera is for the site itself, everything else sensitive is off for all", () => {
  assert.match(PERMISSIONS_POLICY, /camera=\(self\)/);
  for (const f of ["microphone", "geolocation", "payment", "usb", "serial"]) assert.match(PERMISSIONS_POLICY, new RegExp(`${f}=\\(\\)`), f);
  assert.doesNotMatch(PERMISSIONS_POLICY, /camera=\*|camera=\(\)/);
});

test("config: the site applies the list to every path, in production only for the strict parts", async () => {
  const text = await readFile("next.config.ts", "utf8");
  assert.match(text, /const production = process\.env\.NODE_ENV === "production"/);
  assert.match(text, /securityHeaders\(\{ production, scriptInline: true/);
  assert.match(text, /source: "\/:path\*"/);
});

test("stored files keep their own, stricter policy on top of the site's", async () => {
  const text = await readFile("src/lib/media/serve.ts", "utf8");
  assert.match(text, /"Content-Security-Policy": "default-src 'none'; sandbox"/);
});
