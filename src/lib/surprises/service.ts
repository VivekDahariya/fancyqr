import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { surprises, viewers } from "../../db/schema.ts";
import { hashToken, isShareToken, newId, newShareToken } from "../auth/tokens.ts";
import type { Result } from "../auth/validation.ts";
import { CAP_SQL, MSG_TOO_MANY_SURPRISES, capArgs } from "./cap.ts";
import { parseNewSurprise } from "./validation.ts";

// ---------- owner side: every query is scoped to owner_id ----------

const ownedFields = {
  id: surprises.id,
  title: surprises.title,
  textBody: surprises.textBody,
  shareToken: surprises.shareToken,
  maxScans: surprises.maxScans,
  maxViewers: surprises.maxViewers,
  maxScansPerDevice: surprises.maxScansPerDevice,
  allowDownload: surprises.allowDownload,
  scansUsed: surprises.scansUsed,
  revoked: surprises.revoked,
  createdAt: surprises.createdAt,
  viewersUsed: sql<number>`(select count(*) from ${viewers} where ${viewers.surpriseId} = ${surprises.id})`.mapWith(
    Number,
  ),
};

export async function createSurprise(
  db: Db,
  ownerId: string,
  input: unknown,
): Promise<Result<{ id: string; shareToken: string }>> {
  const parsed = parseNewSurprise(input);
  if (!parsed.ok) return parsed;
  const id = newId();
  const shareToken = newShareToken();
  // Only if this owner has room: the check is part of the insert, so simultaneous creations cannot both pass.
  const r = await db.$client.execute({
    sql: `INSERT INTO surprises
            (id, owner_id, title, text_body, media_kind, share_token, max_scans, max_viewers, max_scans_per_device, allow_download)
          SELECT ?, ?, ?, ?, 'none', ?, ?, ?, ?, ? WHERE ${CAP_SQL}`,
    args: [
      id,
      ownerId,
      parsed.value.title,
      parsed.value.textBody,
      shareToken,
      parsed.value.maxScans,
      parsed.value.maxViewers,
      parsed.value.maxScansPerDevice,
      parsed.value.allowDownload ? 1 : 0,
      ...capArgs(ownerId),
    ],
  });
  if (r.rowsAffected !== 1) return { ok: false, error: MSG_TOO_MANY_SURPRISES };
  return { ok: true, value: { id, shareToken } };
}

export async function listOwnedSurprises(db: Db, ownerId: string) {
  return db
    .select(ownedFields)
    .from(surprises)
    .where(eq(surprises.ownerId, ownerId))
    .orderBy(desc(surprises.createdAt));
}

/** Returns null for a missing id AND for someone else's id: callers answer 404, never 403. */
export async function getOwnedSurprise(db: Db, ownerId: string, id: string) {
  const rows = await db
    .select(ownedFields)
    .from(surprises)
    .where(and(eq(surprises.id, id), eq(surprises.ownerId, ownerId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function revokeOwnedSurprise(db: Db, ownerId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(surprises)
    .set({ revoked: true })
    .where(and(eq(surprises.id, id), eq(surprises.ownerId, ownerId)))
    .returning({ id: surprises.id });
  return rows.length > 0;
}

export async function deleteOwnedSurprise(db: Db, ownerId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(surprises)
    .where(and(eq(surprises.id, id), eq(surprises.ownerId, ownerId)))
    .returning({ id: surprises.id });
  return rows.length > 0;
}

// ---------- viewer side ----------

export type ViewableSurprise = {
  title: string;
  textBody: string | null;
  mediaKind: "image" | "video" | "none";
  allowDownload: boolean;
};

export type ViewResult =
  | { status: "ok"; surprise: ViewableSurprise }
  | { status: "not_found" } // unknown, malformed or revoked: indistinguishable on purpose
  | { status: "limit_reached" } // total scans used up
  | { status: "device_limit_reached" } // this device used up its views-per-device allowance
  | { status: "viewers_full" }; // a new device, but max_viewers distinct devices already exist

/**
 * Every successful view counts toward max_scans (including a device reopening it), but a
 * single device can use at most max_scans_per_device of them.
 * A new device is admitted only while fewer than max_viewers devices exist; existing
 * devices can keep reopening until max_scans is used up.
 * viewerKey is the device id from the viewer's cookie; only its hash is stored.
 *
 * The admit + consume steps run as ONE atomic batch (all-or-nothing, a single round trip),
 * so simultaneous viewers can never exceed either limit.
 */
export async function viewSurprise(
  db: Db,
  shareToken: unknown,
  viewerKey: unknown,
): Promise<ViewResult> {
  if (!isShareToken(shareToken)) return { status: "not_found" };
  if (typeof viewerKey !== "string" || viewerKey.length === 0 || viewerKey.length > 200) {
    return { status: "not_found" };
  }
  const viewerHash = hashToken(viewerKey);
  const client = db.$client;

  const results = await client.batch(
    [
      // 1. Admit: add this device only if scans remain AND there is room for another device.
      //    A device that already exists hits the conflict and is left unchanged.
      {
        sql: `INSERT INTO viewers (surprise_id, viewer_hash, scans)
              SELECT s.id, ?, 0 FROM surprises s
              WHERE s.share_token = ? AND s.revoked = 0 AND s.scans_used < s.max_scans
                AND (SELECT count(*) FROM viewers v WHERE v.surprise_id = s.id) < s.max_viewers
              ON CONFLICT (surprise_id, viewer_hash) DO NOTHING`,
        args: [viewerHash, shareToken],
      },
      // 2. Consume one scan, but only for a device that is now admitted.
      {
        sql: `UPDATE surprises SET scans_used = scans_used + 1
              WHERE share_token = ? AND revoked = 0 AND scans_used < max_scans
                AND EXISTS (SELECT 1 FROM viewers v
                            WHERE v.surprise_id = surprises.id AND v.viewer_hash = ?
                              AND v.scans < surprises.max_scans_per_device)
              RETURNING title, text_body, media_kind, allow_download`,
        args: [shareToken, viewerHash],
      },
      // 3. Per-device counter, only if step 2 actually changed a row.
      {
        sql: `UPDATE viewers SET scans = scans + 1
              WHERE viewer_hash = ? AND changes() > 0
                AND surprise_id = (SELECT id FROM surprises WHERE share_token = ?)`,
        args: [viewerHash, shareToken],
      },
    ],
    "write",
  );

  const row = results[1].rows[0];
  if (row) {
    return {
      status: "ok",
      surprise: {
        title: String(row.title),
        textBody: row.text_body === null ? null : String(row.text_body),
        mediaKind: String(row.media_kind) as ViewableSurprise["mediaKind"],
        allowDownload: Number(row.allow_download) === 1,
      },
    };
  }

  // Nothing was consumed. This read only chooses the message; it changes nothing.
  const why = await client.execute({
    sql: `SELECT s.revoked AS revoked,
                 s.scans_used >= s.max_scans AS exhausted,
                 v.scans AS device_scans,
                 s.max_scans_per_device AS device_cap
          FROM surprises s
          LEFT JOIN viewers v ON v.surprise_id = s.id AND v.viewer_hash = ?
          WHERE s.share_token = ?`,
    args: [viewerHash, shareToken],
  });
  const info = why.rows[0];
  if (!info || Number(info.revoked) === 1) return { status: "not_found" };
  if (Number(info.exhausted) === 1) return { status: "limit_reached" };
  if (info.device_scans !== null && Number(info.device_scans) >= Number(info.device_cap)) {
    return { status: "device_limit_reached" };
  }
  return { status: "viewers_full" };
}
