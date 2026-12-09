import type { Result } from "../auth/validation.ts";

export const TITLE_MAX = 100;
export const TEXT_MAX = 2000;
export const MAX_SCANS_LIMIT = 1000;
export const MAX_VIEWERS_LIMIT = 100;

export type NewSurprise = {
  title: string;
  textBody: string;
  maxScans: number;
  maxViewers: number;
  allowDownload: boolean;
};

function intInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

export function parseNewSurprise(input: unknown): Result<NewSurprise> {
  if (typeof input !== "object" || input === null) return fail("Invalid input.");
  const i = input as Record<string, unknown>;

  if (typeof i.title !== "string") return fail("Enter a title.");
  const title = i.title.trim();
  if (title.length < 1 || title.length > TITLE_MAX) {
    return fail(`Title must be 1-${TITLE_MAX} characters.`);
  }

  // v1: text is the only content type, so it is required. Relax this when file upload exists.
  if (typeof i.textBody !== "string") return fail("Enter a message.");
  const textBody = i.textBody.trim();
  if (textBody.length < 1 || textBody.length > TEXT_MAX) {
    return fail(`Message must be 1-${TEXT_MAX} characters.`);
  }

  if (!intInRange(i.maxScans, 1, MAX_SCANS_LIMIT)) {
    return fail(`Total scans must be a whole number from 1 to ${MAX_SCANS_LIMIT}.`);
  }
  if (!intInRange(i.maxViewers, 1, MAX_VIEWERS_LIMIT)) {
    return fail(`Different viewers must be a whole number from 1 to ${MAX_VIEWERS_LIMIT}.`);
  }

  let allowDownload = false;
  if (i.allowDownload !== undefined) {
    if (typeof i.allowDownload !== "boolean") return fail("Invalid download setting.");
    allowDownload = i.allowDownload;
  }

  return {
    ok: true,
    value: { title, textBody, maxScans: i.maxScans, maxViewers: i.maxViewers, allowDownload },
  };
}
