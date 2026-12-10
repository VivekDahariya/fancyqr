// Checks on a browser request that changes something, before any file is read from it.

/** True when the request came from a page of this same site (the Origin header names this host). */
export function isSameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Room for the multipart envelope around the file itself. */
export const UPLOAD_OVERHEAD_BYTES = 64 * 1024;

/** The declared body size, or null when it is missing or not a plain non-negative integer. */
export function declaredLength(header: string | null): number | null {
  if (header === null || !/^\d{1,12}$/.test(header)) return null;
  return Number(header);
}
