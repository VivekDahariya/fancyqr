import "server-only";
import { cookies } from "next/headers";
import { readViewerKey } from "../viewer/device-cookie.ts";
import { getTicketSecret } from "./ticket-secret.ts";
import { signTicket, ticketCookieName, TICKET_LIFETIME_SEC, verifyTicket } from "./ticket.ts";

const isProd = process.env.NODE_ENV === "production";
const nowSec = () => Math.floor(Date.now() / 1000);

/**
 * Gives this device the right to fetch one surprise's pictures for a short while. Call it only after the
 * viewer was admitted and the view counted, from a Server Action. The cookie is private to the page
 * (HttpOnly), sent only to /api/media, and never to other sites (SameSite=Strict).
 */
export async function issueMediaTicket(surpriseId: string, deviceKey: string): Promise<void> {
  const token = signTicket({ secret: getTicketSecret(), surpriseId, deviceKey, nowSec: nowSec() });
  (await cookies()).set(ticketCookieName(surpriseId), token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "strict",
    path: "/api/media",
    maxAge: TICKET_LIFETIME_SEC,
  });
}

/** Does this request carry a valid ticket for this surprise, made for this very device? */
export async function hasMediaTicket(surpriseId: string): Promise<boolean> {
  const token = (await cookies()).get(ticketCookieName(surpriseId))?.value;
  if (!token) return false;
  const deviceKey = await readViewerKey();
  if (!deviceKey) return false;
  return verifyTicket(token, { secret: getTicketSecret(), surpriseId, deviceKey, nowSec: nowSec() });
}

/** The ticket cookie's value, for counting what this ticket has been sent. Check hasMediaTicket first. */
export async function getMediaTicketToken(surpriseId: string): Promise<string | null> {
  return (await cookies()).get(ticketCookieName(surpriseId))?.value ?? null;
}
