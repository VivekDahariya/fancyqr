import assert from "node:assert/strict";
import { test } from "node:test";
import { expandIpv6, parseClientIp } from "./ip.ts";

test("parseClientIp prefers x-real-ip over x-forwarded-for", () => {
  assert.equal(parseClientIp("203.0.113.7", "198.51.100.1"), "203.0.113.7");
});

test("parseClientIp falls back to the first x-forwarded-for entry", () => {
  assert.equal(parseClientIp(null, "198.51.100.1, 10.0.0.1"), "198.51.100.1");
  assert.equal(parseClientIp("", "198.51.100.1"), "198.51.100.1");
});

test("parseClientIp trims whitespace", () => {
  assert.equal(parseClientIp("  203.0.113.7  ", null), "203.0.113.7");
  assert.equal(parseClientIp("  2001:DB8::1  ", null), "2001:db8:0:0::/64");
});

test("parseClientIp returns unknown for malformed or oversized values", () => {
  assert.equal(parseClientIp("1.2.3.4 <script>", null), "unknown");
  assert.equal(parseClientIp("not an ip", null), "unknown");
  assert.equal(parseClientIp("1".repeat(65), null), "unknown");
  assert.equal(parseClientIp("1".repeat(9000), null), "unknown");
  assert.equal(parseClientIp(`${"1:".repeat(4000)}1`, null), "unknown");
  assert.equal(parseClientIp(null, "evil'; DROP TABLE users;--"), "unknown");
});

test("parseClientIp returns unknown when no header is present", () => {
  assert.equal(parseClientIp(null, null), "unknown");
  assert.equal(parseClientIp("", ""), "unknown");
  assert.equal(parseClientIp(" ", ","), "unknown");
});

test("parseClientIp: every address in one IPv6 /64 is the same visitor, another /64 is not", () => {
  const a = parseClientIp("2001:db8:aaaa:bbbb::1", null);
  assert.equal(a, "2001:db8:aaaa:bbbb::/64");
  for (const same of ["2001:db8:aaaa:bbbb:1:2:3:4", "2001:db8:aaaa:bbbb:ffff:ffff:ffff:ffff", "2001:db8:aaaa:bbbb::", "2001:DB8:AAAA:BBBB:0:0:0:9"]) {
    assert.equal(parseClientIp(same, null), a, same);
  }
  for (const other of ["2001:db8:aaaa:bbbc::1", "2001:db8:aaab:bbbb::1", "2001:db9:aaaa:bbbb::1", "3001:db8:aaaa:bbbb::1"]) {
    assert.notEqual(parseClientIp(other, null), a, other);
  }
});

test("parseClientIp: spellings of one IPv6 address agree", () => {
  const want = "2001:db8:0:0::/64";
  for (const s of ["2001:db8::1", "2001:0db8:0000:0000:0000:0000:0000:0001", "2001:DB8:0:0:0:0:0:1", "2001:db8:0:0::1", "2001:db8::0.0.0.1"]) {
    assert.equal(parseClientIp(s, null), want, s);
  }
  assert.equal(parseClientIp("::1", null), "0:0:0:0::/64");
  assert.equal(parseClientIp("fe80::1", null), "fe80:0:0:0::/64");
  assert.equal(parseClientIp("1:2:3:4:5:6:7:8", null), "1:2:3:4::/64");
});

test("parseClientIp: an IPv4-mapped IPv6 address is the IPv4 address it carries", () => {
  assert.equal(parseClientIp("::ffff:203.0.113.7", null), "203.0.113.7");
  assert.equal(parseClientIp("::FFFF:cb00:7107", null), "203.0.113.7");
  assert.equal(parseClientIp("0:0:0:0:0:ffff:203.0.113.7", null), "203.0.113.7");
  assert.equal(parseClientIp("::ffff:203.0.113.7", null), parseClientIp("203.0.113.7", null));
  assert.notEqual(parseClientIp("::fffe:203.0.113.7", null), "203.0.113.7", "only the real mapped prefix counts");
  assert.equal(parseClientIp("::203.0.113.7", null), "0:0:0:0::/64", "an IPv4-compatible address is an ordinary IPv6 one");
});

test("parseClientIp: things that are not a plain address are unknown, never a key a visitor can vary freely", () => {
  for (const bad of [
    "fe80::1%eth0", "[2001:db8::1]", "[2001:db8::1]:443", "203.0.113.7:8080", "2001:db8::1/64", "203.0.113.7/24",
    ":::", "::::", "1::2::3", "12345::1", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7", "1:2:3:4:5:6:7::8", ":1:2:3:4:5:6:7", "1:2:3:4:5:6:7:",
    "1.2.3", "1.2.3.4.5", "256.1.1.1", "01.2.3.4", "1.2.3.04", "1..2.3", "::1.2.3", "::ffff:1.2.3.256", "g::1", "0x7f.0.0.1", "",
  ]) {
    assert.equal(parseClientIp(bad, null), "unknown", JSON.stringify(bad));
  }
});

test("parseClientIp: the key is short and made only of letters, digits, dots, colons, slash", () => {
  for (const s of ["203.0.113.7", "2001:db8::1", "::ffff:1.2.3.4", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"]) {
    const r = parseClientIp(s, null);
    assert.match(r, /^[0-9a-f:./]{3,25}$/, s);
  }
});

test("expandIpv6 alone: right groups for good addresses, null for every malformed one", () => {
  assert.deepEqual(expandIpv6("2001:db8::1"), [0x2001, 0xdb8, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(expandIpv6("::"), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(expandIpv6("1::"), [1, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(expandIpv6("::8"), [0, 0, 0, 0, 0, 0, 0, 8]);
  assert.deepEqual(expandIpv6("1:2:3:4:5:6:7:8"), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(expandIpv6("::ffff:255.0.1.2"), [0, 0, 0, 0, 0, 0xffff, 0xff00, 0x102]);
  assert.deepEqual(expandIpv6("1:2:3:4:5:6:7::"), [1, 2, 3, 4, 5, 6, 7, 0]);
  for (const bad of [
    "1::2::3", ":::", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7", "1:2:3:4:5:6:7::8", "1:2:3:4::5:6:7:8", "12345::1", "g::1", "1:-2::", "1:+2::", "1: 2::", "::1.2.3.256", "::1.2.3", "::1.2.3.4.5", "::1.2.-3.4", "::1.2.3.x", "::1..3.4", "::1.2.3.1e1", "::1.2.3. 4", "::1.2.3.04", "::1.2.3.", "::.1.2.3", "fe80::1%eth0", "", ":", "1:",
  ]) {
    assert.equal(expandIpv6(bad), null, JSON.stringify(bad));
  }
});
