import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The two routes that send a stored file count what they send before they send it, and cannot be reached without it.
const ROUTES = ["src/app/api/media/[id]/route.ts", "src/app/api/media/[id]/download/route.ts"];

test("budget routes: the owner is counted as the owner and a viewer by the ticket's own value", async () => {
  for (const f of ROUTES) {
    const text = await readFile(f, "utf8");
    assert.match(text, /if \(row\) budget = ownerBudget\(user\.id\)/, f);
    assert.match(text, /const token = await getMediaTicketToken\((?:viewable|downloadable)\.surpriseId\)/, f);
    assert.match(text, /budget = viewerBudget\(token\)/, f);
    assert.equal((text.match(/ownerBudget\(/g) ?? []).length, 1, f);
    assert.equal((text.match(/viewerBudget\(/g) ?? []).length, 1, f);
  }
});

test("budget routes: no file is read from storage before the allowance has answered, and what is sent is counted", async () => {
  for (const f of ROUTES) {
    const text = await readFile(f, "utf8");
    assert.match(text, /if \(!row \|\| !budget\) return NOT_FOUND\(\);/, f);
    const notFound = text.indexOf("if (!row || !budget) return NOT_FOUND();");
    const gate = text.indexOf("refuseOverBudget(db, budget)");
    const send = text.indexOf("return meterResponse(db, budget, await serveStoredFile(");
    assert.ok(notFound > 0 && gate > notFound && send > gate, `${f}: found, then let in, then sent counted`);
    assert.match(text, /if \(refused\) return refused;/, f);
    assert.equal((text.match(/serveStoredFile\(/g) ?? []).length, 1, f);
    assert.equal((text.match(/meterResponse\(/g) ?? []).length, 1, f);
    assert.ok(text.indexOf("serveStoredFile(") > gate, `${f}: nothing is read before the gate`);
  }
});

test("budget routes: viewing and saving share one allowance, so saving is no way round it", async () => {
  const helper = await readFile("src/lib/media/serve-budget.ts", "utf8");
  assert.equal((helper.match(/scope: "media-viewer"/g) ?? []).length, 1);
  assert.equal((helper.match(/scope: "media-owner"/g) ?? []).length, 1);
  assert.match(helper, /rateLimit\(db, \{ \.\.\.budget, cost: 1, nowSec \}\)/);
  assert.match(helper, /rateLimit\(db, \{ \.\.\.budget, cost: delta, nowSec \}\)/);
});

test("budget routes: the ticket value is read in one place, after the ticket was checked", async () => {
  const access = await readFile("src/lib/media/viewer-access.ts", "utf8");
  assert.match(access, /export async function getMediaTicketToken\(surpriseId: string\)/);
  assert.match(access, /\.get\(ticketCookieName\(surpriseId\)\)\?\.value \?\? null/);
  for (const f of ROUTES) {
    const text = await readFile(f, "utf8");
    assert.ok(text.indexOf("hasMediaTicket(") < text.indexOf("getMediaTicketToken("), f);
  }
});
