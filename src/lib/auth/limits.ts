import type { Db } from "../../db/client.ts";
import { rateLimit } from "../ratelimit.ts";
import { parseEmail } from "./validation.ts";

export const POLICY = {
  loginIp: { scope: "login-ip", limit: 20, windowSec: 15 * 60 },
  loginEmail: { scope: "login-email", limit: 10, windowSec: 15 * 60 },
  signupIp: { scope: "signup-ip", limit: 5, windowSec: 60 * 60 },
  // Generous on purpose: a whole venue (a wedding hall) can share one Wi-Fi IP.
  viewIp: { scope: "view-ip", limit: 120, windowSec: 10 * 60 },
  // "Is this drawing taken?" probes, counted per logged-in user.
  drawingCheck: { scope: "drawing-check", limit: 60, windowSec: 10 * 60 },
} as const;

export type GateResult = { ok: true } | { ok: false; error: string };

// One generic message for every limiter, so a blocked caller learns nothing about which one tripped.
function blocked(retryAfterSec: number): GateResult {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60));
  return {
    ok: false,
    error: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
  };
}

/** Call BEFORE logIn so a blocked request never reaches the expensive password hash. */
export async function checkLoginAllowed(
  db: Db,
  input: { ip: string; email: unknown; nowSec?: number },
): Promise<GateResult> {
  const byIp = await rateLimit(db, { ...POLICY.loginIp, identifier: input.ip, nowSec: input.nowSec });
  if (!byIp.allowed) return blocked(byIp.retryAfterSec);

  // Same normalisation as logIn, so case and whitespace variants share one counter.
  const email = parseEmail(input.email);
  if (!email.ok) return { ok: true }; // logIn rejects it without hashing anything
  const byEmail = await rateLimit(db, {
    ...POLICY.loginEmail,
    identifier: email.value,
    nowSec: input.nowSec,
  });
  if (!byEmail.allowed) return blocked(byEmail.retryAfterSec);
  return { ok: true };
}

/** Call BEFORE signUp. */
export async function checkSignupAllowed(
  db: Db,
  input: { ip: string; nowSec?: number },
): Promise<GateResult> {
  const byIp = await rateLimit(db, { ...POLICY.signupIp, identifier: input.ip, nowSec: input.nowSec });
  if (!byIp.allowed) return blocked(byIp.retryAfterSec);
  return { ok: true };
}

/** Call BEFORE the "is this drawing taken?" lookup. */
export async function checkDrawingCheckAllowed(
  db: Db,
  input: { userId: string; nowSec?: number },
): Promise<GateResult> {
  const byUser = await rateLimit(db, {
    ...POLICY.drawingCheck,
    identifier: input.userId,
    nowSec: input.nowSec,
  });
  if (!byUser.allowed) return blocked(byUser.retryAfterSec);
  return { ok: true };
}

/** Call BEFORE touching the surprise or the device cookie. */
export async function checkViewAllowed(
  db: Db,
  input: { ip: string; nowSec?: number },
): Promise<GateResult> {
  const byIp = await rateLimit(db, { ...POLICY.viewIp, identifier: input.ip, nowSec: input.nowSec });
  if (!byIp.allowed) return blocked(byIp.retryAfterSec);
  return { ok: true };
}
