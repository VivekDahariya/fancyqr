import { getDb } from "../../../../../../db/index.ts";
import { getCurrentUser } from "../../../../../../lib/auth/current-user.ts";
import { finishDirectUpload } from "../../../../../../lib/media/direct-upload.ts";
import { isSameOrigin } from "../../../../../../lib/media/request-guard.ts";
import { rateLimit } from "../../../../../../lib/ratelimit.ts";
import { getStorage } from "../../../../../../lib/storage/index.ts";

const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status: number) => Response.json(body, { status, headers: NO_STORE });

// Step 3 of a direct upload: the browser says the file has been sent. The owner always comes from the session; the
// address only names the upload, and an upload that is not the session's own is simply "not available".
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) return json({ error: "Not allowed." }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ error: "Please log in again." }, 401);

  const { id } = await context.params;
  const db = await getDb();
  const limited = await rateLimit(db, { scope: "media-finish", identifier: user.id, limit: 120, windowSec: 600 });
  if (!limited.allowed) return Response.json({ error: "Too many uploads. Wait a moment and try again." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterSec) } });

  const result = await finishDirectUpload(db, getStorage(), user.id, id);
  if (!result.ok) return json({ error: result.error }, 400);
  return json(result.value, 201);
}
