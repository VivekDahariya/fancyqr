import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The rule for who may fetch a file is short and lives in one place. These checks keep it that way:
// a later edit must not add a way in that skips the owner check or the ticket.
const ROUTE = "src/app/api/media/[id]/route.ts";

test("access: the file route lets in the owner, or a ticket holder for an open surprise, and nobody else", async () => {
  const text = await readFile(ROUTE, "utf8");
  assert.match(text, /getOwnedMedia\(/, "the owner path");
  assert.match(text, /getViewableMedia\(/, "files of open surprises only");
  assert.match(text, /hasMediaTicket\(viewable\.surpriseId\)/, "the ticket is checked for the file's own surprise");
  assert.equal((text.match(/serveStoredFile\(/g) ?? []).length, 1, "there is exactly one way to send a file");
  assert.doesNotMatch(text, /searchParams|request\.url|\.headers\.get\("(?!range)/i, "nothing from the request, apart from Range, decides access");
});

test("access: a ticket is only ever handed out after a view was counted", async () => {
  const text = await readFile("src/app/actions/scan.ts", "utf8");
  const consumed = text.indexOf("viewSurpriseByQr(");
  const issued = text.indexOf("issueMediaTicket(content.id");
  assert.ok(consumed > 0 && issued > consumed, "issued after the view is consumed");
  assert.match(text, /result\.status === "ok"/);
  assert.equal((text.match(/issueMediaTicket\(/g) ?? []).length, 1);
  assert.ok(text.indexOf("getTicketSecret()") < consumed, "a missing key is found before a view is used up");
});

test("access: nobody else issues tickets", async () => {
  const { readdir } = await import("node:fs/promises");
  const { join } = await import("node:path");
  async function walk(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) out.push(...(await walk(p)));
      else if (/\.tsx?$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
    }
    return out;
  }
  const users: string[] = [];
  for (const f of await walk("src")) if (/issueMediaTicket\(/.test(await readFile(f, "utf8")) && !/viewer-access\.ts$/.test(f)) users.push(f);
  assert.deepEqual(users, ["src/app/actions/scan.ts"]);
});
