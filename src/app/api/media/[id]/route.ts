import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { getOwnedMedia } from "../../../../lib/media/service.ts";
import { serveStoredFile } from "../../../../lib/media/serve.ts";
import { getStorage } from "../../../../lib/storage/index.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });

// A file for its owner, while editing. Anything that is not the owner's, malformed or missing is the same 404.
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NOT_FOUND();
  const user = await getCurrentUser();
  if (!user) return NOT_FOUND();
  const row = await getOwnedMedia(await getDb(), user.id, id);
  if (!row) return NOT_FOUND();
  return serveStoredFile(getStorage(), row.storageKey, row.mime, request.headers.get("range"));
}
