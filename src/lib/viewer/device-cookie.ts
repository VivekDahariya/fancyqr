import "server-only";
import { cookies } from "next/headers";
import { isSessionToken, newSessionToken } from "../auth/tokens.ts";

const isProd = process.env.NODE_ENV === "production";
// "__Host-" needs Secure + Path=/ + no Domain, so it is production (https) only, like the session cookie.
const DEVICE_COOKIE = isProd ? "__Host-fancyqr_device" : "fancyqr_device";
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60; // browsers cap cookie lifetime at about 400 days

/**
 * The device id for this browser: the cookie value if it is well formed, otherwise a fresh
 * random one that is set now. Only its hash is ever stored. Best effort by design: clearing
 * cookies makes a browser look like a new device. Cookies may only be set in a Server Action
 * or Route Handler.
 */
export async function getOrCreateViewerKey(): Promise<string> {
  const store = await cookies();
  const existing = store.get(DEVICE_COOKIE)?.value;
  if (isSessionToken(existing)) return existing;
  const { token } = newSessionToken(); // same 256-bit generator as sessions
  store.set(DEVICE_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
  return token;
}

/** The device id if this browser already has one; never creates it (safe in Route Handlers that only check). */
export async function readViewerKey(): Promise<string | null> {
  const value = (await cookies()).get(DEVICE_COOKIE)?.value;
  return isSessionToken(value) ? value : null;
}
