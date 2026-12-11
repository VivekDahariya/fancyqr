import { test } from "node:test";
import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const exists = (p: string) => access(p).then(() => true, () => false);

async function sourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await sourceFiles(p)));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

test("new surprise: the page opens the slide editor, for a logged-in owner with room, with their storage numbers", async () => {
  const page = await readFile("src/app/dashboard/new/page.tsx", "utf8");
  assert.match(page, /import \{ DeckEditor \} from "\.\.\/\.\.\/ui\/deck-editor\.tsx"/);
  assert.match(page, /<DeckEditor limits=\{\{ titleMax: TITLE_MAX, maxScans: MAX_SCANS_LIMIT, maxViewers: MAX_VIEWERS_LIMIT \}\} storage=\{storage\} \/>/);
  assert.match(page, /if \(!user\) redirect\("\/login"\)/);
  assert.match(page, /hasRoomForSurprise\(db, user\.id\)/);
  assert.match(page, /getStorageUsage\(db, user\.id\)/);
  assert.ok(page.indexOf("hasRoomForSurprise(") < page.indexOf("<DeckEditor"), "the limit is said before the editor opens");
  assert.doesNotMatch(page, /existing=/, "this page only creates");
});

test("new surprise: the old form, its action and its field reader are gone, and nothing points at them", async () => {
  for (const f of ["src/app/ui/create-surprise-form.tsx", "src/lib/surprises/form.ts", "src/lib/surprises/form.test.ts", "src/app/dashboard/new/deck/page.tsx"]) {
    assert.equal(await exists(f), false, f);
  }
  const actions = await readFile("src/app/actions/surprises.ts", "utf8");
  assert.deepEqual([...actions.matchAll(/export async function (\w+)/g)].map((m) => m[1]).sort(), ["deleteSurpriseAction", "revokeSurpriseAction"]);
  assert.doesNotMatch(actions, /createSurprise|SurpriseFormState|surprises\/form\.ts/);
  for (const f of (await sourceFiles("src")).filter((f) => !f.endsWith("new-page.test.ts"))) {
    const text = await readFile(f, "utf8");
    assert.doesNotMatch(text, /create-surprise-form|CreateSurpriseForm|createSurpriseAction|surpriseInputFromForm|dashboard\/new\/deck/, f);
  }
});

test("new surprise: editing and the dashboard are unchanged in how they reach the editor", async () => {
  const edit = await readFile("src/app/dashboard/[id]/edit/page.tsx", "utf8");
  assert.match(edit, /<DeckEditor[\s\S]*existing=\{\{/);
  const dash = await readFile("src/app/dashboard/page.tsx", "utf8");
  assert.match(dash, /<Link href="\/dashboard\/new" className="fq-btn fq-btn-primary">\s*Create a surprise\s*<\/Link>/);
});
