import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";
import { SESSION_TTL_MS } from "../../lib/auth/session.ts";
import { TICKET_LIFETIME_SEC } from "../../lib/media/ticket.ts";
import { CONTACT_EMAIL, CONTACT_HREF, LEGAL_UPDATED } from "../../lib/site-info.ts";

const privacy = await readFile("src/app/privacy/page.tsx", "utf8");
const terms = await readFile("src/app/terms/page.tsx", "utf8");

test("legal: the privacy page quotes the real cookie lifetimes", async () => {
  assert.equal(SESSION_TTL_MS, 30 * 24 * 60 * 60 * 1000, "the sign-in lasts 30 days");
  assert.match(privacy, /up to 30 days/);
  assert.equal(TICKET_LIFETIME_SEC, 30 * 60, "the permission cookie lasts 30 minutes");
  assert.match(privacy, /about 30 minutes/);
  const device = await readFile("src/lib/viewer/device-cookie.ts", "utf8");
  assert.match(device, /MAX_AGE_SECONDS = 400 \* 24 \* 60 \* 60/);
  assert.match(privacy, /up to about a year/);
});

test("legal: the privacy page says nothing the code does not do (no analytics, no ad or tracking tools in the project)", async () => {
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).join(" ");
  assert.doesNotMatch(deps, /analytics|gtag|segment|mixpanel|posthog|plausible|sentry|hotjar|fullstory|amplitude/i);
  assert.match(privacy, /do not use advertising, tracking or analytics cookies/);
});

test("legal: both pages share one contact address and one date, and point to the contact", () => {
  assert.match(CONTACT_EMAIL, /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i);
  assert.equal(CONTACT_HREF, `mailto:${CONTACT_EMAIL}`);
  assert.match(LEGAL_UPDATED, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  for (const page of [privacy, terms]) {
    assert.match(page, /<a href=\{CONTACT_HREF\}>\{CONTACT_EMAIL\}<\/a>/, "the contact link is built from the shared constants");
    assert.doesNotMatch(page, /CONTACT_URL/);
    assert.match(page, /LEGAL_UPDATED/);
  }
});

test("legal: the privacy page names the real outside services, and the terms say it is a personal project with limited liability", async () => {
  assert.match(privacy, /Vercel for hosting, Turso for the database, and Tigris for picture and video/);
  const files = await readFile("src/lib/storage/r2.ts", "utf8");
  assert.match(files, /aws4fetch/, "file storage is the S3-compatible client the privacy text describes");
  assert.match(privacy, /personal, non-commercial project/);
  assert.match(terms, /<h2>A personal project<\/h2>/);
  assert.match(terms, /As far as the law allows/);
  assert.match(terms, /Do not upload music, films, photos or other work that belongs to someone else/);
});

test("legal: the footer links to both pages and is on every page, after the content", async () => {
  const footer = await readFile("src/app/ui/site-footer.tsx", "utf8");
  assert.match(footer, /href="\/privacy"/);
  assert.match(footer, /href="\/terms"/);
  const layout = await readFile("src/app/layout.tsx", "utf8");
  assert.ok(layout.indexOf("{children}") < layout.indexOf("<SiteFooter />"));
});

test("error pages: the not-found page offers the way home, and the error page never prints the error's own message", async () => {
  const nf = await readFile("src/app/not-found.tsx", "utf8");
  assert.match(nf, /href="\/"/);
  assert.match(nf, /href="\/scan"/);
  for (const f of ["src/app/error.tsx", "src/app/global-error.tsx"]) {
    const text = await readFile(f, "utf8");
    assert.match(text, /^"use client";/, f);
    assert.doesNotMatch(text, /error\.message|error\.stack|String\(error\)/, f);
    assert.match(text, /onClick=\{reset\}/, f);
  }
  const page = await readFile("src/app/error.tsx", "utf8");
  assert.match(page, /\{error\.digest \? /, "the reference code is shown only when there is one");
});

test("branding: the icons and the share image exist, the leftover starter files are gone, and the address for previews is set", async () => {
  for (const f of ["src/app/icon.tsx", "src/app/apple-icon.tsx", "src/app/opengraph-image.tsx"]) await access(f);
  for (const f of ["src/app/favicon.ico", "public/next.svg", "public/vercel.svg", "public/file.svg", "public/globe.svg", "public/window.svg"]) {
    await assert.rejects(access(f), `${f} should be gone`);
  }
  const layout = await readFile("src/app/layout.tsx", "utf8");
  assert.match(layout, /metadataBase: new URL\(siteUrl\)/);
  assert.match(layout, /process\.env\.VERCEL_PROJECT_PRODUCTION_URL/);
});

test("legal: a long web address in the text wraps instead of running off a phone screen", async () => {
  const css = await readFile("src/app/globals.css", "utf8");
  assert.match(css, /\.fq-prose a \{\s*overflow-wrap: anywhere;/);
});
