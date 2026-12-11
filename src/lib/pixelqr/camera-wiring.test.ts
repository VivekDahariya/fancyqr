import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source guards for the camera screen: the promises that matter most for privacy and safety, kept in a test because a
// browser camera cannot be run in the unit tests (the browser check covers the behavior).
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const camera = read("../../app/ui/camera-scanner.tsx");
const worker = read("../../app/ui/scan-worker.ts");
const reader = read("../../app/ui/frame-reader.ts");
const scanner = read("../../app/ui/qr-scanner.tsx");

test("camera: pictures are never sent anywhere - no network calls in the camera screen, the worker or the frame reader", () => {
  for (const [name, src] of [
    ["camera-scanner", camera],
    ["scan-worker", worker],
    ["frame-reader", reader],
  ] as const) {
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|FormData|openByQrAction/, name);
  }
});

test("camera: a code is only handed on after the same reading came up in agreeing frames", () => {
  assert.match(camera, /createAgreement\(\)/);
  assert.match(camera, /const key = agreement\.push\(`\$\{res\.token\}\\n\$\{res\.drawing\}`\)/);
  assert.match(camera, /if \(key !== null\) \{/);
  // onFound is called only inside that branch
  assert.equal((camera.match(/onFoundRef\.current\(/g) ?? []).length, 1);
  assert.ok(camera.indexOf("onFoundRef.current(") > camera.indexOf("if (key !== null)"));
});

test("camera: the camera is switched off when a code is accepted, when the screen closes and when an error happens", () => {
  assert.match(camera, /getTracks\(\)\.forEach\(\(t\) => t\.stop\(\)\)/);
  assert.match(camera, /function stopCamera\(\)/);
  const cleanup = camera.slice(camera.indexOf("return () => {\n      cancelled = true;"));
  assert.match(cleanup, /stopCamera\(\);/);
  assert.match(cleanup, /reader\.close\(\);/);
  assert.match(camera, /function fail\(message: string\) \{\n      stopCamera\(\);/);
  // a stream that arrives after the screen was closed is stopped at once
  assert.match(camera, /if \(cancelled\) \{\n\s+s\.getTracks\(\)\.forEach\(\(t\) => t\.stop\(\)\);/);
  // a pending "open" never fires after the screen was left
  assert.match(camera, /if \(disposed\) return;/);
});

test("camera: the video is muted and plays inline, and only the environment camera is asked for, with no audio", () => {
  assert.match(camera, /<video[^>]*\bmuted\b[^>]*\bplaysInline\b/);
  assert.match(camera, /audio: false/);
  assert.match(camera, /facingMode: \{ ideal: "environment" \}/);
});

test("camera: the secure-connection check and the error messages are in place", () => {
  assert.match(camera, /window\.isSecureContext/);
  for (const name of ["NotAllowedError", "NotFoundError", "NotReadableError"]) assert.match(camera, new RegExp(name));
});

test("camera: the scan page opens a surprise from the camera and from an image through one function", () => {
  assert.equal((scanner.match(/openByQrAction\(/g) ?? []).length, 1);
  assert.match(scanner, /<CameraScanner/);
  assert.match(scanner, /onFound=\{\(token, drawing\) => void openSurprise\(token, drawing\)\}/);
  assert.match(scanner, /htmlFor="qr-file"/);
});

test("camera: frames are only handed to a worker that checks them, and the worker only answers the page", () => {
  assert.match(worker, /readFrameRequest\(e\.data\)/);
  assert.match(reader, /new Worker\(new URL\("\.\/scan-worker\.ts", import\.meta\.url\)/);
  assert.match(reader, /worker\.onerror = fallBack/);
});
