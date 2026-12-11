import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { TICKET_LIFETIME_SEC, signTicket, ticketCookieName, verifyTicket } from "./ticket.ts";

const SECRET = "a-long-random-server-secret-for-tests-0123456789";
const SID = "6f1c2c1e-9d52-4a56-8d0b-7c1e0f3b2a11";
const OTHER_SID = "7f1c2c1e-9d52-4a56-8d0b-7c1e0f3b2a22";
const DEVICE = "d".repeat(64);
const NOW = 1_800_000_000;
const base = { secret: SECRET, surpriseId: SID, deviceKey: DEVICE, nowSec: NOW };
const make = (over: Partial<typeof base> = {}) => signTicket({ ...base, ...over });

test("ticket: a ticket opens the surprise it was made for, on the device it was made for", () => {
  assert.equal(verifyTicket(make(), base), true);
});

test("ticket: it works for its whole lifetime and not a second longer", () => {
  const t = make();
  assert.equal(verifyTicket(t, { ...base, nowSec: NOW + 1 }), true);
  assert.equal(verifyTicket(t, { ...base, nowSec: NOW + TICKET_LIFETIME_SEC - 1 }), true);
  assert.equal(verifyTicket(t, { ...base, nowSec: NOW + TICKET_LIFETIME_SEC }), false, "expired exactly at the end");
  assert.equal(verifyTicket(t, { ...base, nowSec: NOW + TICKET_LIFETIME_SEC + 1 }), false);
  assert.equal(verifyTicket(t, { ...base, nowSec: NOW + 86400 }), false);
});

test("ticket: the lifetime is short", () => {
  assert.ok(TICKET_LIFETIME_SEC <= 60 * 60);
});

test("ticket: a ticket from the future (a clock far off, or a forged expiry) is refused", () => {
  const t = make({ nowSec: NOW + 10 * TICKET_LIFETIME_SEC });
  assert.equal(verifyTicket(t, base), false);
});

test("ticket: another surprise, another device, another secret: all refused", () => {
  const t = make();
  assert.equal(verifyTicket(t, { ...base, surpriseId: OTHER_SID }), false);
  assert.equal(verifyTicket(t, { ...base, deviceKey: "e".repeat(64) }), false);
  assert.equal(verifyTicket(t, { ...base, secret: SECRET + "x" }), false);
});

test("ticket: a ticket made for another surprise cannot be passed off as this one", () => {
  const forOther = make({ surpriseId: OTHER_SID });
  assert.equal(verifyTicket(forOther, base), false);
  // even by swapping the id inside it
  assert.equal(verifyTicket(forOther.replace(OTHER_SID, SID), base), false);
});

test("ticket: changing any single part invalidates it", () => {
  const parts = make().split(".");
  assert.equal(parts.length, 5);
  for (let i = 0; i < parts.length; i++) {
    const copy = [...parts];
    const last = copy[i].slice(-1);
    copy[i] = copy[i].slice(0, -1) + (last === "0" ? "1" : "0");
    assert.equal(verifyTicket(copy.join("."), base), false, `part ${i}`);
  }
});

test("ticket: a longer expiry cannot be written in, even with the other parts intact", () => {
  const [v, id, exp, tag, sig] = make().split(".");
  const longer = [v, id, String(Number(exp) + 100000), tag, sig].join(".");
  assert.equal(verifyTicket(longer, base), false);
});

test("ticket: malformed values are refused, never thrown on", () => {
  const good = make();
  const cases: unknown[] = [undefined, null, 0, 1, {}, [], "", ".", "....", "v1", "v1.a.b.c", good + ".extra", "." + good, good.slice(0, -3), "v2" + good.slice(2), good.toUpperCase(), " " + good, good + " ", "x".repeat(5000), `v1.${SID}.-5.${"a".repeat(32)}.sig`, `v1.${SID}.1e9.${"a".repeat(32)}.sig`, `v1.${SID}.${"9".repeat(40)}.${"a".repeat(32)}.sig`];
  for (const c of cases) assert.equal(verifyTicket(c, base), false, String(c).slice(0, 40));
});

test("ticket: empty secret or device key never verifies, and cannot be signed", () => {
  assert.throws(() => make({ secret: "" }));
  assert.throws(() => make({ deviceKey: "" }));
  assert.equal(verifyTicket(make(), { ...base, secret: "" }), false);
  assert.equal(verifyTicket(make(), { ...base, deviceKey: "" }), false);
});

test("ticket: surprise ids that could confuse the format are refused", () => {
  for (const bad of ["", "a.b", "a b", "a/b", "a\0b", "x".repeat(65), "é"]) {
    assert.throws(() => make({ surpriseId: bad }), /Invalid surprise id/, JSON.stringify(bad));
    assert.equal(verifyTicket("v1.x.1.2.3", { ...base, surpriseId: bad }), false);
    assert.throws(() => ticketCookieName(bad));
  }
});

test("ticket: the same inputs make the same ticket, and different devices make different ones", () => {
  assert.equal(make(), make());
  assert.notEqual(make(), make({ deviceKey: "e".repeat(64) }));
  assert.notEqual(make(), make({ nowSec: NOW + 1 }));
});

test("ticket: nothing secret leaks into the ticket text", () => {
  const t = make();
  assert.ok(!t.includes(SECRET) && !t.includes(DEVICE));
  assert.ok(t.length < 200, `fits comfortably in a cookie (${t.length})`);
});

test("ticket: the cookie is named per surprise and the name is a valid cookie name", () => {
  assert.equal(ticketCookieName(SID), `fancyqr_media_${SID}`);
  assert.notEqual(ticketCookieName(SID), ticketCookieName(OTHER_SID));
  assert.match(ticketCookieName(SID), /^[A-Za-z0-9_-]+$/);
});

// A ticket built by hand the way signTicket builds one, so that the checks in verifyTicket are tested on
// tickets that carry a VALID signature (a tampered signature would be refused for that reason alone).
function forge({ secret = SECRET, version = "v1", surpriseId = SID, exp = NOW + TICKET_LIFETIME_SEC, deviceKey = DEVICE } = {}): string {
  const mac = (label: string, data: string) => createHmac("sha256", secret).update(label).update("\0").update(data);
  const tag = mac("fancyqr-ticket-device", deviceKey).digest("hex").slice(0, 32);
  const body = [version, surpriseId, exp, tag].join(".");
  return `${body}.${mac("fancyqr-ticket-signature", body).digest("base64url")}`;
}

test("ticket: the forge helper really makes what signTicket makes (so the next tests mean something)", () => {
  assert.equal(forge(), make());
});

test("ticket: a correctly signed ticket of another version is refused", () => {
  assert.equal(verifyTicket(forge({ version: "v2" }), base), false);
  assert.equal(verifyTicket(forge({ version: "" }), base), false);
});

test("ticket: a ticket signed with an empty secret is never accepted, even by a server whose secret is empty", () => {
  const forged = forge({ secret: "" });
  assert.equal(verifyTicket(forged, { ...base, secret: "" }), false);
  assert.equal(verifyTicket(forged, base), false);
});

test("ticket: a correctly signed ticket with an expiry too far ahead, or already past, is refused", () => {
  assert.equal(verifyTicket(forge({ exp: NOW + TICKET_LIFETIME_SEC + 1 }), base), false);
  assert.equal(verifyTicket(forge({ exp: NOW }), base), false);
  assert.equal(verifyTicket(forge({ exp: NOW + TICKET_LIFETIME_SEC }), base), true);
});
