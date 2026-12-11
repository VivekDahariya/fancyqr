import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The video upload route repeats the picture route's guards with its own limits. These checks keep it that way:
// a later edit must not drop a guard or let the request decide who the owner is.
const ROUTE = "src/app/api/media/video/route.ts";

test("video route: same-origin, session, declared length, size cap and rate limit come before the file is read", async () => {
  const text = await readFile(ROUTE, "utf8");
  const at = (needle: RegExp) => text.search(needle);
  const order = [at(/isSameOrigin\(/), at(/getCurrentUser\(/), at(/declaredLength\(/), at(/MEDIA_LIMITS\.videoBytes/), at(/rateLimit\(/), at(/formData\(\)/)];
  assert.ok(order.every((n) => n >= 0), `every guard is present: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "and they run in that order");
});

test("video route: the owner comes from the session, never from the request", async () => {
  const text = await readFile(ROUTE, "utf8");
  assert.match(text, /uploadVideo\(db, getStorage\(\), user\.id,/);
  assert.doesNotMatch(text, /searchParams|ownerId\s*[:=]\s*(?:body|form|req)|request\.url/);
});

test("video route: it has its own rate-limit scope and only a POST handler", async () => {
  const text = await readFile(ROUTE, "utf8");
  assert.match(text, /scope: "media-upload-video"/);
  assert.equal((text.match(/export async function (\w+)/g) ?? []).join(","), "export async function POST");
  const pictures = await readFile("src/app/api/media/route.ts", "utf8");
  assert.doesNotMatch(pictures, /media-upload-video/, "the two routes do not share a counter");
});

test("video route: the size cap is the video limit, not the picture limit", async () => {
  const text = await readFile(ROUTE, "utf8");
  assert.doesNotMatch(text, /imageBytes/);
  assert.match(text, /MEDIA_LIMITS\.videoBytes \+ UPLOAD_OVERHEAD_BYTES/);
});
