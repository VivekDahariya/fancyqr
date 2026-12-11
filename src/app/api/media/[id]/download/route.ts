import { getDb } from "../../../../../db/index.ts";
import { getCurrentUser } from "../../../../../lib/auth/current-user.ts";
import { downloadFilename } from "../../../../../lib/media/download-name.ts";
import { serveStoredFile } from "../../../../../lib/media/serve.ts";
import { getOwnedMedia, type MediaRow } from "../../../../../lib/media/service.ts";
import { meterResponse, ownerBudget, refuseOverBudget, viewerBudget, type MediaBudget } from "../../../../../lib/media/serve-budget.ts";
import { getMediaTicketToken, hasMediaTicket } from "../../../../../lib/media/viewer-access.ts";
import { getDownloadableMedia } from "../../../../../lib/media/viewer-download.ts";
import { getStorage } from "../../../../../lib/storage/index.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });

// The same file as /api/media/<id>, sent so that the browser saves it. Who may have it: its owner, or a viewer whose
// device holds a valid ticket for the surprise it belongs to - and only if the maker allowed saving. Everything else
// (saving not allowed, no ticket, a revoked surprise, malformed or unknown) is the same 404, so nothing reveals what exists.
// This only switches the saving button off. A viewer can always see the file, and a browser's own tools can fetch what
// it shows, so "not allowed" is a request to behave, not a lock.
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NOT_FOUND();
  const db = await getDb();

  let row: MediaRow | null = null;
  let budget: MediaBudget | null = null;
  const user = await getCurrentUser();
  if (user) {
    row = await getOwnedMedia(db, user.id, id);
    if (row) budget = ownerBudget(user.id);
  }
  if (!row) {
    const downloadable = await getDownloadableMedia(db, id);
    if (downloadable && (await hasMediaTicket(downloadable.surpriseId))) {
      const token = await getMediaTicketToken(downloadable.surpriseId);
      if (token) {
        row = downloadable;
        budget = viewerBudget(token);
      }
    }
  }
  if (!row || !budget) return NOT_FOUND();
  // Let in only while the ticket's (or the owner's) allowance is not used up; what is sent is counted as it goes.
  const refused = await refuseOverBudget(db, budget);
  if (refused) return refused;
  return meterResponse(db, budget, await serveStoredFile(getStorage(), row.storageKey, row.mime, request.headers.get("range"), { filename: downloadFilename(row.kind, row.mime, row.id) }));
}
