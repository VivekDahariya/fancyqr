import type { Db } from "../../db/client.ts";
import { rateLimit } from "../ratelimit.ts";
import { TICKET_LIFETIME_SEC } from "./ticket.ts";

/**
 * How much a single ticket (one admitted view) or one owner may have sent out. Pictures and videos pass through the
 * app, so this is what stops one request loop from using a month's transfer allowance.
 *
 * What is counted is what is really SENT, in whole MiB, as it is sent: a browser that asks for "the rest of the video"
 * and stops reading when the viewer skips ahead is charged only for what it received. A request is let in while the
 * allowance is not used up (and counts 1 at once), the sending is counted every STEP_MIB, and the sending stops the moment the allowance
 * runs out, so even many requests at the same time cannot send much more than the allowance (at most STEP_MIB each).
 *
 * A viewer's allowance belongs to the TICKET, not the device: opening the surprise again is another counted view and
 * brings a new ticket with a new allowance, so watching a surprise several times never runs into it, but looping on one
 * ticket does. 600 MiB is four times the most one account can store (150 MB).
 */
export const MIB = 1024 * 1024;
export const STEP_MIB = 4;
export const VIEWER_BUDGET_MIB = 600;
export const OWNER_BUDGET_MIB = 1000;
export const OWNER_WINDOW_SEC = 600;

export type MediaBudget = { scope: string; identifier: string; limit: number; windowSec: number };

/** Pass the ticket cookie's value. */
export function viewerBudget(ticketToken: string): MediaBudget {
  return { scope: "media-viewer", identifier: ticketToken, limit: VIEWER_BUDGET_MIB, windowSec: TICKET_LIFETIME_SEC };
}

export function ownerBudget(userId: string): MediaBudget {
  return { scope: "media-owner", identifier: userId, limit: OWNER_BUDGET_MIB, windowSec: OWNER_WINDOW_SEC };
}

function tooMany(retryAfterSec: number): Response {
  return new Response("Too many downloads for now. Please try again later.", {
    status: 429,
    headers: { "Retry-After": String(retryAfterSec), "Cache-Control": "private, no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** null: the allowance is not used up, go ahead (this counts 1). Otherwise the answer to send instead of the file. */
export async function refuseOverBudget(db: Db, budget: MediaBudget, nowSec?: number): Promise<Response | null> {
  const r = await rateLimit(db, { ...budget, cost: 1, nowSec });
  return r.allowed ? null : tooMany(r.retryAfterSec);
}

/**
 * The same response, but its body is counted as it is sent. Answers without a body (not found, not satisfiable) are
 * returned as they are. Call it only after refuseOverBudget let the request in, which already counted 1.
 */
export function meterResponse(db: Db, budget: MediaBudget, response: Response, nowSec?: number): Response {
  if (!response.body) return response;
  const reader = response.body.getReader();
  let sent = 0;
  let charged = 1; // the 1 that letting the request in cost
  const owed = () => Math.ceil(sent / MIB);
  // Counting is not allowed to break a send that was already let in: if the database cannot be reached now, carry on.
  async function charge(): Promise<boolean> {
    const delta = owed() - charged;
    if (delta <= 0) return true;
    charged += delta;
    try {
      return (await rateLimit(db, { ...budget, cost: delta, nowSec })).allowed;
    } catch {
      return true;
    }
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        await charge();
        controller.close();
        return;
      }
      sent += value.byteLength;
      if (owed() - charged >= STEP_MIB && !(await charge())) {
        // The allowance ran out while sending: stop here.
        await reader.cancel().catch(() => {});
        controller.error(new Error("download allowance used up"));
        return;
      }
      controller.enqueue(value);
    },
    async cancel(reason) {
      await charge(); // the viewer stopped reading (skipped ahead, closed the page): count what was sent
      await reader.cancel(reason).catch(() => {});
    },
  }, { highWaterMark: 0 });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
