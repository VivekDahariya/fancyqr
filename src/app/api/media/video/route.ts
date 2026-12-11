import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { MEDIA_LIMITS } from "../../../../lib/media/config.ts";
import { UPLOAD_OVERHEAD_BYTES, declaredLength, isSameOrigin } from "../../../../lib/media/request-guard.ts";
import { uploadVideo } from "../../../../lib/media/video-upload.ts";
import { rateLimit } from "../../../../lib/ratelimit.ts";
import { getStorage } from "../../../../lib/storage/index.ts";

const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status: number) => Response.json(body, { status, headers: NO_STORE });

// Upload one video. Same rules as pictures, with the video size limit and a tighter rate limit (videos are big).
// The owner always comes from the session; the form field is only the file.
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) return json({ error: "Not allowed." }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ error: "Please log in again." }, 401);

  const length = declaredLength(request.headers.get("content-length"));
  if (length === null) return json({ error: "Invalid upload." }, 411);
  if (length > MEDIA_LIMITS.videoBytes + UPLOAD_OVERHEAD_BYTES) return json({ error: "That file is too large." }, 413);

  const db = await getDb();
  const limited = await rateLimit(db, { scope: "media-upload-video", identifier: user.id, limit: 20, windowSec: 600 });
  if (!limited.allowed) return Response.json({ error: "Too many uploads. Wait a moment and try again." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterSec) } });

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return json({ error: "Invalid upload." }, 400);
  }
  if (!(file instanceof File)) return json({ error: "Choose a file." }, 400);

  const result = await uploadVideo(db, getStorage(), user.id, new Uint8Array(await file.arrayBuffer()));
  if (!result.ok) return json({ error: result.error }, 400);
  return json(result.value, 201);
}
