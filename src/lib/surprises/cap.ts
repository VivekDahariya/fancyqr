import { count, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { surprises } from "../../db/schema.ts";

// How many surprises one account can have at a time. Revoked ones count until they are deleted: they still take
// up a row, a QR and files. The check is part of the insert itself (see CAP_SQL), so two creations at the same
// moment can never get past it; the page only mentions it earlier so nobody designs a surprise they cannot save.

export const MAX_SURPRISES_PER_USER = 25;

export const MSG_TOO_MANY_SURPRISES = `You can have up to ${MAX_SURPRISES_PER_USER} surprises. Delete one you no longer need to make a new one.`;

/** Part of an INSERT ... SELECT ... WHERE: true while the owner (the first "?") has room for one more. Its two values are capArgs(). */
export const CAP_SQL = "(SELECT count(*) FROM surprises WHERE owner_id = ?) < ?";

export function capArgs(ownerId: string): [string, number] {
  return [ownerId, MAX_SURPRISES_PER_USER];
}

export async function countOwnedSurprises(db: Db, ownerId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(surprises).where(eq(surprises.ownerId, ownerId));
  return row?.n ?? 0;
}

export async function hasRoomForSurprise(db: Db, ownerId: string): Promise<boolean> {
  return (await countOwnedSurprises(db, ownerId)) < MAX_SURPRISES_PER_USER;
}
