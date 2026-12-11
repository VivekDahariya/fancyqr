import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { getOwnedMedia, type MediaRow } from "../../../../lib/media/service.ts";
import { serveStoredFile } from "../../../../lib/media/serve.ts";
import { hasMediaTicket } from "../../../../lib/media/viewer-access.ts";
import { getViewableMedia } from "../../../../lib/media/viewer-media.ts";
import { getStorage } from "../../../../lib/storage/index.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });

// A file goes to exactly two kinds of caller: its owner (logged in, while editing), or a viewer whose
// device holds a valid ticket for the surprise the file belongs to (given when the viewer opened it).
// Anything else - not the owner, no ticket, a ticket for another surprise or device, a revoked surprise,
// malformed or missing - is the same 404, so nothing reveals what exists.
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NOT_FOUND();
  const db = await getDb();

  let row: MediaRow | null = null;
  const user = await getCurrentUser();
  if (user) row = await getOwnedMedia(db, user.id, id);
  if (!row) {
    const viewable = await getViewableMedia(db, id);
    if (viewable && (await hasMediaTicket(viewable.surpriseId))) row = viewable;
  }
  if (!row) return NOT_FOUND();
  return serveStoredFile(getStorage(), row.storageKey, row.mime, request.headers.get("range"));
}
