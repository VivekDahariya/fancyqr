import { isIP } from "node:net";

/**
 * Picks the client IP from the forwarded headers: x-real-ip first, then the first
 * x-forwarded-for entry. Anything missing or malformed becomes "unknown".
 * Only trustworthy behind a platform that sets these headers itself (Vercel replaces both with the real address).
 *
 * The result is the key the per-address limits count against, so it is made as hard to dodge as it can be:
 * - An IPv6 visitor normally controls a whole /64 (billions of addresses), so every IPv6 address counts as its
 *   /64 network ("2001:db8:1:2::/64"). Otherwise changing the last half of the address would reset every limit.
 * - An IPv4-mapped IPv6 address ("::ffff:203.0.113.7") counts as the IPv4 address it carries.
 * - Different spellings of one address (compressed, expanded, upper case) give the same result.
 * - A zone ("%eth0"), a port, brackets or anything else that is not a plain address is "unknown".
 */
export function parseClientIp(realIp: string | null, forwardedFor: string | null): string {
  const candidate = (realIp ?? "").trim() || (forwardedFor ?? "").split(",")[0].trim();
  if (!candidate) return "unknown";
  const kind = isIP(candidate); // strict: no zone, port, brackets, prefix length, leading zeros or stray characters
  if (kind === 4) return candidate;
  if (kind !== 6) return "unknown";
  const groups = expandIpv6(candidate);
  if (!groups) return "unknown";
  const mapped = ipv4FromMapped(groups);
  if (mapped) return mapped;
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`;
}

/** The 8 sixteen-bit groups of an IPv6 address, or null. Checked on its own as well, so it never depends on isIP having looked first. */
export function expandIpv6(text: string): number[] | null {
  let s = text.toLowerCase();
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    const texts = tail.split(".");
    if (texts.length !== 4 || !texts.every((o) => /^(0|[1-9][0-9]{0,2})$/.test(o))) return null;
    const octets = texts.map(Number);
    if (octets.some((o) => o > 255)) return null;
    s = `${s.slice(0, lastColon + 1)}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] === "" ? [] : halves[0].split(":");
  const rest = halves.length === 2 ? (halves[1] === "" ? [] : halves[1].split(":")) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const parts = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const out: number[] = [];
  for (const p of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
    out.push(parseInt(p, 16));
  }
  return out;
}

function ipv4FromMapped(g: number[]): string | null {
  if (g.slice(0, 5).some((x) => x !== 0) || g[5] !== 0xffff) return null;
  return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
}
