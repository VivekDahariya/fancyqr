import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Who may save a file is short and lives in one place. These checks keep it that way: a later edit must not add a
// way in that skips the owner check, the maker's setting or the ticket.
const ROUTE = "src/app/api/media/[id]/download/route.ts";

test("download route: the owner, or a ticket holder for a surprise that allows saving, and nobody else", async () => {
  const text = await readFile(ROUTE, "utf8");
  assert.match(text, /getCurrentUser\(\)/, "the owner comes from the session");
  assert.match(text, /getOwnedMedia\(/, "the owner path");
  assert.match(text, /getDownloadableMedia\(/, "only files of surprises that allow saving");
  assert.match(text, /hasMediaTicket\(downloadable\.surpriseId\)/, "the ticket is checked for the file's own surprise");
  assert.doesNotMatch(text, /getViewableMedia\(/, "the plain viewing lookup must not be used here");
  assert.equal((text.match(/serveStoredFile\(/g) ?? []).length, 1, "there is exactly one way to send a file");
  assert.doesNotMatch(text, /searchParams|request\.url|\.headers\.get\("(?!range)/i, "nothing from the request, apart from Range, decides access");
  assert.doesNotMatch(text, /ownerId\s*[:=]\s*(?:body|form|req)/);
});

test("download route: the file is sent to be saved, under a name made on the server", async () => {
  const text = await readFile(ROUTE, "utf8");
  assert.match(text, /filename:\s*downloadFilename\(row\.kind,\s*row\.mime,\s*row\.id\)/);
});

test("download route: refusals are one answer for every reason", async () => {
  const text = await readFile(ROUTE, "utf8");
  assert.equal((text.match(/new Response\(/g) ?? []).length, 1, "the only response built here is the 404");
  assert.match(text, /status:\s*404/);
});

test("download: the viewer shows the save button only when the maker allowed it", async () => {
  const viewer = await readFile("src/app/ui/deck-viewer.tsx", "utf8");
  assert.match(viewer, /allowDownload\s*=\s*false/, "off unless told otherwise");
  assert.match(viewer, /\{allowDownload \? \(\s*<section className=\{styles\.save\} aria-label="Save to your device">\s*<SaveSurprise deck=\{deck\} \/>/);
  assert.doesNotMatch(viewer, /\/api\/media\/\$\{f\.id\}\/download|saveableFiles/, "no single-file links any more");
  const scanner = await readFile("src/app/ui/qr-scanner.tsx", "utf8");
  assert.match(scanner, /<DeckViewer deck=\{s\.deck\} allowDownload=\{s\.allowDownload\}/);
});
