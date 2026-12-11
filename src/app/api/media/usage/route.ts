import { getDb } from "../../../../db/index.ts";
import { getCurrentUser } from "../../../../lib/auth/current-user.ts";
import { getStorageUsage } from "../../../../lib/media/usage-query.ts";

const NO_STORE = { "Cache-Control": "private, no-store" };

// How much of their storage the logged-in owner has used. Only the owner from the session is ever counted.
export async function GET(): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Please log in again." }, { status: 401, headers: NO_STORE });
  return Response.json(await getStorageUsage(await getDb(), user.id), { headers: NO_STORE });
}
