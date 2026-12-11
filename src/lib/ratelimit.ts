import type { Db } from "../db/client.ts";
import { hashToken } from "./auth/tokens.ts";

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSec: number };

export type RateLimitInput = {
  /** Short fixed name of the thing being limited, e.g. "login-ip". Lowercase letters, digits, : _ - */
  scope: string;
  /** What is being counted (an IP, an email, a device id). Stored only as a hash. */
  identifier: string;
  /** Attempts allowed per window. */
  limit: number;
  windowSec: number;
  /** How much this one call counts for (default 1). Lets a call be weighed, e.g. by the megabytes it will send. */
  cost?: number;
  /** Unix seconds. Tests only; in production the database clock is used. */
  nowSec?: number;
};

const SCOPE_RE = /^[a-z0-9:_-]{1,40}$/;
const MAX_WINDOW_SEC = 86_400;
const PRUNE_AFTER_SEC = 86_400; // rows whose window started over a day ago are dead for any allowed window
const MAX_IDENTIFIER_LENGTH = 1024;
const MAX_COST = 1_000_000;

/**
 * Fixed-window attempt counter. Every call counts as one attempt, or as `cost` attempts (blocked calls too).
 * The prune and the counter update run as one atomic batch, so simultaneous callers can
 * never get past the limit. Throws on invalid options and on database failure (fail closed).
 */
export async function rateLimit(db: Db, input: RateLimitInput): Promise<RateLimitResult> {
  const { scope, identifier, limit, windowSec } = input;
  const cost = input.cost ?? 1;
  if (typeof scope !== "string" || !SCOPE_RE.test(scope)) {
    throw new Error("rateLimit: invalid scope");
  }
  if (
    typeof identifier !== "string" ||
    identifier.length === 0 ||
    identifier.length > MAX_IDENTIFIER_LENGTH
  ) {
    throw new Error("rateLimit: invalid identifier");
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("rateLimit: limit must be a whole number >= 1");
  }
  if (!Number.isInteger(windowSec) || windowSec < 1 || windowSec > MAX_WINDOW_SEC) {
    throw new Error("rateLimit: windowSec must be a whole number from 1 to 86400");
  }
  if (!Number.isInteger(cost) || cost < 1 || cost > MAX_COST) {
    throw new Error("rateLimit: cost must be a whole number from 1 to 1000000");
  }
  if (input.nowSec !== undefined && !Number.isInteger(input.nowSec)) {
    throw new Error("rateLimit: nowSec must be a whole number");
  }

  const now = input.nowSec ?? null; // null -> the database clock (unixepoch())
  const key = `${scope}:${hashToken(identifier)}`;

  const results = await db.$client.batch(
    [
      {
        sql: `DELETE FROM rate_limits WHERE window_start < coalesce(?, unixepoch()) - ?`,
        args: [now, PRUNE_AFTER_SEC],
      },
      {
        // One statement, so it is atomic. In DO UPDATE every expression sees the OLD row.
        sql: `INSERT INTO rate_limits (key, window_start, count)
              VALUES (?, coalesce(?, unixepoch()), ?)
              ON CONFLICT (key) DO UPDATE SET
                count = CASE WHEN rate_limits.window_start <= coalesce(?, unixepoch()) - ?
                             THEN ? ELSE rate_limits.count + ? END,
                window_start = CASE WHEN rate_limits.window_start <= coalesce(?, unixepoch()) - ?
                                    THEN coalesce(?, unixepoch()) ELSE rate_limits.window_start END
              RETURNING count, window_start, coalesce(?, unixepoch()) AS now`,
        args: [key, now, cost, now, windowSec, cost, cost, now, windowSec, now, now],
      },
    ],
    "write",
  );

  const row = results[1].rows[0];
  if (!row) throw new Error("rateLimit: counter update returned no row");
  const count = Number(row.count);
  if (count <= limit) return { allowed: true };
  const retryAfterSec = Math.max(1, Number(row.window_start) + windowSec - Number(row.now));
  return { allowed: false, retryAfterSec };
}
