import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

async function sources(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await sources(p)));
    else if (/\.tsx?$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

test("architecture: surprises are deleted only through cleanup.ts, which also removes their files", async () => {
  const offenders: string[] = [];
  for (const f of await sources("src")) {
    const text = await readFile(f, "utf8");
    if (/deleteOwnedSurprise\s*\(/.test(text) && !/lib\/(media\/cleanup|surprises\/service)\.ts$/.test(f)) offenders.push(f);
  }
  assert.deepEqual(offenders, [], "call deleteSurpriseWithFiles instead, or a file is left behind");
});

test("architecture: the media routes only ever use the owner from the session", async () => {
  for (const f of ["src/app/api/media/route.ts", "src/app/api/media/[id]/route.ts"]) {
    const text = await readFile(f, "utf8");
    assert.match(text, /getCurrentUser/, f);
    assert.doesNotMatch(text, /searchParams|ownerId\s*[:=]\s*(?:body|form|req)/, f);
  }
});
