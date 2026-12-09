/**
 * Picks the client IP from the forwarded headers: x-real-ip first, then the first
 * x-forwarded-for entry. Anything missing or malformed becomes "unknown".
 * Only trustworthy behind a platform that sets these headers itself.
 */
export function parseClientIp(realIp: string | null, forwardedFor: string | null): string {
  const candidate = (realIp ?? "").trim() || (forwardedFor ?? "").split(",")[0].trim();
  if (!candidate || candidate.length > 64 || !/^[0-9A-Fa-f:.]+$/.test(candidate)) {
    return "unknown";
  }
  return candidate.toLowerCase();
}
