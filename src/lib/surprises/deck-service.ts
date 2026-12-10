import type { Db } from "../../db/client.ts";
import { surprises } from "../../db/schema.ts";
import { newId, newShareToken } from "../auth/tokens.ts";
import { countElements } from "../deck/edit.ts";
import type { Deck } from "../deck/types.ts";
import { mediaRefs, parseDeckJson } from "../deck/validate.ts";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import { MAX_SCANS_LIMIT, MAX_VIEWERS_LIMIT, TITLE_MAX } from "./validation.ts";

// Creating a surprise from the slide editor. Everything arrives from the browser, so every field is
// checked here and the stored deck is the validator's clean copy, never the submitted text.

export const MSG_EMPTY_DECK = "Add something to your surprise before saving it.";
export const MSG_MEDIA_NOT_YET = "Pictures and videos cannot be added yet.";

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
  // Uploaded files arrive with the upload step. Until then a deck that points at a file is refused,
  // so nothing can reference a file that was never checked as belonging to this owner.
  const refs = mediaRefs(deck.value);
  if (refs.imageIds.length + refs.videoIds.length > 0) return fail(MSG_MEDIA_NOT_YET);

  return ok({
    title,
    maxScans: i.maxScans,
    maxViewers: i.maxViewers,
    maxScansPerDevice: i.maxScansPerDevice,
    allowDownload: i.allowDownload,
    deck: deck.value,
  });
}

/** The owner always comes from the session. The row is written in one INSERT, so it exists whole or not at all. */
export async function createDeckSurprise(
  db: Db,
  ownerId: string,
  input: unknown,
): Promise<Result<{ id: string; shareToken: string }>> {
  const parsed = parseNewDeckSurprise(input);
  if (!parsed.ok) return parsed;
  const id = newId();
  const shareToken = newShareToken();
  await db.insert(surprises).values({
    id,
    ownerId,
    title: parsed.value.title,
    textBody: null,
    content: JSON.stringify(parsed.value.deck),
    mediaKind: "none",
    shareToken,
    maxScans: parsed.value.maxScans,
    maxViewers: parsed.value.maxViewers,
    maxScansPerDevice: parsed.value.maxScansPerDevice,
    allowDownload: parsed.value.allowDownload,
  });
  return ok({ id, shareToken });
}
