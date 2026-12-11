import type { StorageUsage } from "./storage-usage.ts";

// Runs in the browser. Asks the server how much of the account's storage is used. Never throws: if anything is off,
// the answer is null and the editor keeps showing what it had.

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

export async function fetchStorageUsage(fetchFn: typeof fetch = fetch): Promise<StorageUsage | null> {
  let response: Response;
  try {
    response = await fetchFn("/api/media/usage", { credentials: "same-origin", cache: "no-store" });
  } catch {
    return null;
  }
  if (response.status !== 200) return null;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null) return null;
  const { used, unused, cap } = body as Record<string, unknown>;
  if (!isCount(used) || !isCount(unused) || !isCount(cap) || cap === 0 || unused > used) return null;
  return { used, unused, cap };
}
