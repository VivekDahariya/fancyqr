import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * A viewer ticket lets one device fetch the pictures of ONE surprise it has just opened. It is created
 * only after the view has been counted, so fetching pictures never costs a view, and it is useless to
 * anyone else:
 *   - it names the surprise (it cannot open another surprise's pictures),
 *   - it names the viewer's device (copying it to another browser does not work),
 *   - it expires after TICKET_LIFETIME_SEC,
 *   - it is signed with a server secret (it cannot be made or changed by the viewer).
 * Format: v1.<surpriseId>.<expiresAtSec>.<deviceTag>.<signature>
 */
export const TICKET_LIFETIME_SEC = 30 * 60;

const VERSION = "v1";
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_TOKEN_LENGTH = 300;

const mac = (secret: string, label: string, data: string) => createHmac("sha256", secret).update(label).update("\0").update(data);

const deviceTag = (secret: string, deviceKey: string) => mac(secret, "fancyqr-ticket-device", deviceKey).digest("hex").slice(0, 32);
const signature = (secret: string, body: string) => mac(secret, "fancyqr-ticket-signature", body).digest("base64url");

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type TicketInput = { secret: string; surpriseId: string; deviceKey: string; nowSec: number };

export function signTicket({ secret, surpriseId, deviceKey, nowSec }: TicketInput): string {
  if (!ID.test(surpriseId)) throw new Error("Invalid surprise id.");
  if (secret.length === 0 || deviceKey.length === 0) throw new Error("Missing secret or device key.");
  const body = [VERSION, surpriseId, Math.floor(nowSec) + TICKET_LIFETIME_SEC, deviceTag(secret, deviceKey)].join(".");
  return `${body}.${signature(secret, body)}`;
}

/** True only for an untampered, unexpired ticket made for exactly this surprise and this device. */
export function verifyTicket(token: unknown, { secret, surpriseId, deviceKey, nowSec }: TicketInput): boolean {
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return false;
  if (secret.length === 0 || deviceKey.length === 0 || !ID.test(surpriseId)) return false;
  const parts = token.split(".");
  if (parts.length !== 5) return false;
  const [version, id, expires, tag, sig] = parts;
  if (version !== VERSION || id !== surpriseId || !/^\d{1,12}$/.test(expires)) return false;
  const exp = Number(expires);
  if (exp <= nowSec || exp > nowSec + TICKET_LIFETIME_SEC) return false;
  const signatureOk = sameText(sig, signature(secret, parts.slice(0, 4).join(".")));
  const deviceOk = sameText(tag, deviceTag(secret, deviceKey));
  return signatureOk && deviceOk;
}

/** One cookie per surprise, so opening two surprises at once does not break the first. */
export function ticketCookieName(surpriseId: string): string {
  if (!ID.test(surpriseId)) throw new Error("Invalid surprise id.");
  return `fancyqr_media_${surpriseId}`;
}
