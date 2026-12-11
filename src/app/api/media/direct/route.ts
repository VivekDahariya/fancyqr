import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { canUploadDirectly, startDirectUpload } from "../../../../lib/media/direct-upload.ts";
import { declaredLength, isSameOrigin } from "../../../../lib/media/request-guard.ts";
import { rateLimit } from "../../../../lib/ratelimit.ts";
import { getStorage } from "../../../../lib/storage/index.ts";

const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status: number) => Response.json(body, { status, headers: NO_STORE });
/** The request is only {"kind": "...", "size": 123}. */
const MAX_BODY_BYTES = 1024;

// Step 1 of a direct upload: reserve room and get a signed address. The owner always comes from the session; the body
// only says what kind of file and how many bytes. When this storage cannot take files from a browser, the answer says so
// and the browser uses the ordinary upload instead.
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) return json({ error: "Not allowed." }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ error: "Please log in again." }, 401);

  const length = declaredLength(request.headers.get("content-length"));
  if (length === null) return json({ error: "Invalid upload." }, 411);
  if (length > MAX_BODY_BYTES) return json({ error: "Invalid upload." }, 413);

  const storage = getStorage();
  if (!canUploadDirectly(storage)) return json({ direct: false }, 200);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid upload." }, 400);
  }
  const record = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!record || (record.kind !== "image" && record.kind !== "video")) return json({ error: "Invalid upload." }, 400);

  const db = await getDb();
  // The same allowances as uploading through the server, so changing the route does not change how much anyone may upload.
  const limited =
    record.kind === "video"
      ? await rateLimit(db, { scope: "media-upload-video", identifier: user.id, limit: 20, windowSec: 600 })
      : await rateLimit(db, { scope: "media-upload", identifier: user.id, limit: 60, windowSec: 600 });
  if (!limited.allowed) return Response.json({ error: "Too many uploads. Wait a moment and try again." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterSec) } });

  const result = await startDirectUpload(db, storage, user.id, { kind: record.kind, size: record.size });
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ direct: true, ...result.value }, 201);
}
