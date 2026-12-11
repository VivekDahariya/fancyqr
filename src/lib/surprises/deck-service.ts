import type { Db } from "../../db/client.ts";
import { newId, newShareToken } from "../auth/tokens.ts";
import { countElements } from "../deck/edit.ts";
import { MSG_EMPTY_DECK } from "../deck/elements.ts";
import type { Deck } from "../deck/types.ts";
import { mediaRefs, parseDeckJson } from "../deck/validate.ts";
import { MSG_MEDIA_MISSING } from "../media/messages.ts";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import { CAP_SQL, MSG_TOO_MANY_SURPRISES, capArgs, hasRoomForSurprise } from "./cap.ts";
import { MAX_SCANS_LIMIT, MAX_VIEWERS_LIMIT, TITLE_MAX } from "./validation.ts";

// Creating a surprise from the slide editor. Everything arrives from the browser, so every field is
// checked here and the stored deck is the validator's clean copy, never the submitted text.

export { MSG_EMPTY_DECK };
export { MSG_MEDIA_MISSING };

export type NewDeckSurprise = {
  title: string;
  maxScans: number;
  maxViewers: number;
  maxScansPerDevice: number;
  allowDownload: boolean;
  deck: Deck;
};

function intInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

export function parseNewDeckSurprise(input: unknown): Result<NewDeckSurprise> {
  if (typeof input !== "object" || input === null) return fail("Invalid input.");
  const i = input as Record<string, unknown>;

  if (typeof i.title !== "string") return fail("Enter a title.");
  const title = i.title.trim();
  if (title.length < 1 || title.length > TITLE_MAX) return fail(`Title must be 1-${TITLE_MAX} characters.`);

  if (!intInRange(i.maxScans, 1, MAX_SCANS_LIMIT)) {
    return fail(`Total views must be a whole number from 1 to ${MAX_SCANS_LIMIT}.`);
  }
  if (!intInRange(i.maxViewers, 1, MAX_VIEWERS_LIMIT)) {
    return fail(`Different devices must be a whole number from 1 to ${MAX_VIEWERS_LIMIT}.`);
  }
  if (!intInRange(i.maxScansPerDevice, 1, MAX_SCANS_LIMIT)) {
    return fail(`Views per device must be a whole number from 1 to ${MAX_SCANS_LIMIT}.`);
  }
  if (i.maxScansPerDevice > i.maxScans) return fail("Views per device cannot be more than the total views.");
  if (typeof i.allowDownload !== "boolean") return fail("Invalid download setting.");

  const deck = parseDeckJson(i.deckJson);
  if (!deck.ok) return deck;
  if (countElements(deck.value) === 0) return fail(MSG_EMPTY_DECK);
  return ok({
    title,
    maxScans: i.maxScans,
    maxViewers: i.maxViewers,
    maxScansPerDevice: i.maxScansPerDevice,
    allowDownload: i.allowDownload,
    deck: deck.value,
  });
}

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/**
 * The owner always comes from the session. A deck that uses uploaded files may only use files this owner
 * uploaded, of the right kind, that no surprise has claimed yet. The surprise row and the claim on its files
 * are ONE atomic batch: the row is inserted only if every file can be claimed, and the claim runs in the same
 * unit. So either the surprise exists with all its files, or nothing changed, even when two saves race for the
 * same picture. (A batch, not an interactive transaction: on a local file database two open transactions in one
 * process would wait on each other.)
 */
export async function createDeckSurprise(
  db: Db,
  ownerId: string,
  input: unknown,
): Promise<Result<{ id: string; shareToken: string }>> {
  const parsed = parseNewDeckSurprise(input);
  if (!parsed.ok) return parsed;
  const id = newId();
  const shareToken = newShareToken();
  const refs = mediaRefs(parsed.value.deck);
  const imageIds = [...new Set(refs.imageIds)];
  const videoIds = [...new Set(refs.videoIds)];

  // The insert itself says "only if this owner has room" (CAP_SQL), so two creations at once cannot both pass.
  const insertFields = [
    id,
    ownerId,
    parsed.value.title,
    JSON.stringify(parsed.value.deck),
    shareToken,
    parsed.value.maxScans,
    parsed.value.maxViewers,
    parsed.value.maxScansPerDevice,
    parsed.value.allowDownload ? 1 : 0,
  ];
  const insertSql = `INSERT INTO surprises
                (id, owner_id, title, text_body, content, media_kind, share_token,
                 max_scans, max_viewers, max_scans_per_device, allow_download)
              SELECT ?, ?, ?, NULL, ?, 'none', ?, ?, ?, ?, ?`;

  if (imageIds.length === 0 && videoIds.length === 0) {
    const r = await db.$client.execute({ sql: `${insertSql} WHERE ${CAP_SQL}`, args: [...insertFields, ...capArgs(ownerId)] });
    if (r.rowsAffected !== 1) return fail(MSG_TOO_MANY_SURPRISES);
    return ok({ id, shareToken });
  }

  const groups: { kind: "image" | "video"; ids: string[] }[] = [];
  if (imageIds.length > 0) groups.push({ kind: "image", ids: imageIds });
  if (videoIds.length > 0) groups.push({ kind: "video", ids: videoIds });
  const allIds = groups.flatMap((g) => g.ids);
  const claimable = groups
    .map((g) => `(SELECT count(*) FROM media WHERE owner_id = ? AND surprise_id IS NULL AND kind = ? AND id IN (${placeholders(g.ids.length)})) = ?`)
    .join(" AND ");
  const claimableArgs = groups.flatMap((g) => [ownerId, g.kind, ...g.ids, g.ids.length]);

  const results = await db.$client.batch(
    [
      // 1. The surprise, only if every file it uses is this owner's, unclaimed and of the right kind.
      {
        sql: `${insertSql} WHERE ${claimable} AND ${CAP_SQL}`,
        args: [...insertFields, ...claimableArgs, ...capArgs(ownerId)],
      },
      // 2. Claim the files for it - only if step 1 really inserted the surprise.
      {
        sql: `UPDATE media SET surprise_id = ?
              WHERE owner_id = ? AND surprise_id IS NULL AND id IN (${placeholders(allIds.length)})
                AND EXISTS (SELECT 1 FROM surprises WHERE id = ?)`,
        args: [id, ownerId, ...allIds, id],
      },
    ],
    "write",
  );

  if (results[0].rowsAffected !== 1 || results[1].rowsAffected !== allIds.length) {
    // Either a file could not be claimed or the owner is at the cap; the second is what the owner can act on.
    return fail((await hasRoomForSurprise(db, ownerId)) ? MSG_MEDIA_MISSING : MSG_TOO_MANY_SURPRISES);
  }
  return ok({ id, shareToken });
}
