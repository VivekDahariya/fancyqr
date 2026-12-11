import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("dashboard layout: Create a surprise is offered only while there is room, and the cap message shows when there is not", async () => {
  const dash = await readFile("src/app/dashboard/page.tsx", "utf8");
  assert.match(dash, /const full = surprises\.length >= MAX_SURPRISES_PER_USER;/);
  assert.match(dash, /\{full \? null : \(\s*<Link href="\/dashboard\/new"/);
  assert.match(dash, /\{full \? \(\s*<p data-testid="surprise-cap"/);
});

test("dashboard layout: Revoke, Delete and their confirm button are drawn as the warning kind of button", async () => {
  const dash = await readFile("src/app/dashboard/page.tsx", "utf8");
  assert.equal((dash.match(/\n\s+danger\n/g) ?? []).length, 2, "both ConfirmActions pass danger");
  const confirm = await readFile("src/app/ui/confirm-action.tsx", "utf8");
  assert.match(confirm, /`fq-btn fq-btn-small\$\{danger \? " fq-btn-danger" : ""\}`/);
  assert.match(confirm, /<button type="submit" className="fq-btn fq-btn-small fq-btn-danger">/);
});
