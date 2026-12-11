import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

const css = await readFile("src/app/globals.css", "utf8");

/** The variables of the first block with this selector (and, for dark, inside the dark media query). */
function tokens(dark: boolean): Record<string, string> {
  const light = css.match(/:root \{([^}]*)\}/)![1];
  const darkBlock = css.match(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/)![1];
  const out: Record<string, string> = {};
  for (const block of dark ? [light, darkBlock] : [light]) for (const m of block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Text and the background it sits on. Every pair must be readable (WCAG AA for normal text is 4.5).
const PAIRS: [string, string][] = [
  ["foreground", "background"],
  ["muted", "background"],
  ["muted", "surface"],
  ["accent", "background"],
  ["accent", "surface"],
  ["accent-fg", "accent"],
  ["accent", "accent-soft"],
  ["danger", "danger-soft"],
  ["foreground", "surface"],
  ["warn", "background"],
  ["warn", "surface"],
  ["ok", "background"],
  ["ok", "surface"],
];

for (const dark of [false, true]) {
  test(`design: every text and background pair in the ${dark ? "dark" : "light"} colors has a contrast of at least 4.5`, () => {
    const t = tokens(dark);
    for (const [fg, bg] of PAIRS) {
      assert.ok(t[fg] && t[bg], `${fg} and ${bg} are defined`);
      assert.ok(contrast(t[fg], t[bg]) >= 4.5, `${fg} on ${bg} is only ${contrast(t[fg], t[bg]).toFixed(2)}`);
    }
  });
}

test("design: the dark colors define every color the light ones do", () => {
  const light = Object.keys(tokens(false));
  const darkBlock = css.match(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/)![1];
  for (const name of light) if (/^(background|foreground|muted|surface|line|accent|accent-fg|accent-soft|danger|danger-soft|warn|ok)$/.test(name)) assert.match(darkBlock, new RegExp(`--${name}:`), name);
});

async function pages(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await pages(p)));
    else if (e.name === "page.tsx") out.push(p);
  }
  return out;
}

test("design: every page has one main element that the skip link can jump to", async () => {
  const files = await pages("src/app");
  assert.ok(files.length >= 8);
  for (const f of files) {
    const text = await readFile(f, "utf8");
    assert.equal((text.match(/<main\b/g) ?? []).length, 1, f);
    assert.match(text, /<main id="main" className="fq-page[^"]*">/, f);
  }
});

test("design: the header is on every page, has a skip link, and is the only place with Log out", async () => {
  const layout = await readFile("src/app/layout.tsx", "utf8");
  assert.ok(layout.indexOf("<SiteHeader />") > 0 && layout.indexOf("<SiteHeader />") < layout.indexOf("{children}"));
  const header = await readFile("src/app/ui/site-header.tsx", "utf8");
  assert.match(header, /href="#main"/);
  assert.equal((header.match(/logoutAction/g) ?? []).length, 2, "imported once, used once");
  assert.doesNotMatch(header, /Create a surprise/, "that name belongs to the one link on the dashboard");
  assert.match(header, /<Suspense fallback=\{null\}>\s*<AccountLinks \/>/, "the cookie is read inside a Suspense boundary");
  for (const f of await pages("src/app")) assert.doesNotMatch(await readFile(f, "utf8"), /logoutAction/, f);
});
