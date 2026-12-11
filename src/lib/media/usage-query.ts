import type { Db } from "../../db/client.ts";
import { MEDIA_LIMITS } from "./config.ts";
import type { StorageUsage } from "./storage-usage.ts";

/** What this owner has uploaded: everything, and the part that no saved surprise uses. Only their own rows are ever counted. */
export async function getStorageUsage(db: Db, ownerId: string): Promise<StorageUsage> {
  const res = await db.$client.execute({
    sql: `SELECT COALESCE(SUM(bytes), 0) AS used,
                 COALESCE(SUM(CASE WHEN surprise_id IS NULL THEN bytes ELSE 0 END), 0) AS unused
          FROM media WHERE owner_id = ?`,
    args: [ownerId],
  });
  const row = res.rows[0];
  return { used: Number(row?.used ?? 0), unused: Number(row?.unused ?? 0), cap: MEDIA_LIMITS.accountBytes };
}
