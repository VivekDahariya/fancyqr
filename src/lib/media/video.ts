import { fail, ok, type Result } from "../pixelqr/result.ts";
import { MEDIA_LIMITS } from "./config.ts";
import { MSG_EMPTY_FILE } from "./messages.ts";
import { MSG_BAD_VIDEO, MSG_NO_VIDEO_TRACK, MSG_VIDEO_CODEC, MSG_VIDEO_TOO_BIG, MSG_VIDEO_TYPE } from "./video-messages.ts";

export type VideoFormat = "mp4" | "webm";

export const VIDEO_MIME: Readonly<Record<VideoFormat, string>> = { mp4: "video/mp4", webm: "video/webm" };
export const VIDEO_EXTENSION: Readonly<Record<VideoFormat, string>> = { mp4: "mp4", webm: "webm" };

export type ProcessedVideo = { data: Uint8Array; format: VideoFormat; mime: string };

// A video cannot be re-encoded here (that would need a video encoder on the server), so it is judged and cleaned in place:
//  - its real bytes decide what it is, never the claimed type;
//  - an MP4 / MOV must be a well-formed chain of boxes (anything after the last whole box is cut off), with one movie and
//    some media data, and its video must use a codec every browser plays;
//  - the places where cameras and editors leave personal details (GPS position, device, dates, free-form notes) are
//    blanked WITHOUT moving a single byte, so every offset inside the file stays right and the video plays as before.
// A WebM file gets the same treatment with its own elements: tags, attachments, chapters, title, writing software, dates and
// track names are overwritten with empty "Void" elements of the same length.

const MAX_BOXES = 100_000;

class Malformed extends Error {}

function startsWith(b: Uint8Array, at: number, bytes: readonly number[]): boolean {
  if (b.length < at + bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) if (b[at + i] !== bytes[i]) return false;
  return true;
}

const FTYP = [0x66, 0x74, 0x79, 0x70];
const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3];

/** MP4 / MOV by its "ftyp" box, WebM by its EBML header; null for anything else. */
export function sniffVideo(b: Uint8Array): VideoFormat | null {
  if (startsWith(b, 0, EBML_MAGIC)) return "webm";
  if (b.length >= 12 && startsWith(b, 4, FTYP)) return "mp4";
  return null;
}

// ---------- MP4 / MOV ----------

type Box = { type: string; start: number; header: number; end: number };

const text4 = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/**
 * The boxes that fill [from, to) exactly, or a throw: nothing may be left over and nothing may run past the end.
 * With `tolerant` (the top level of the file only) the list simply stops at the first thing that is not a whole box.
 */
function readBoxes(b: Uint8Array, view: DataView, from: number, to: number, budget: { left: number }, tolerant = false): Box[] {
  const boxes: Box[] = [];
  let pos = from;
  while (pos < to) {
    if (--budget.left < 0) throw new Malformed();
    let header = 8;
    let end = -1;
    if (to - pos >= 8) {
      const size32 = view.getUint32(pos);
      if (size32 === 0) {
        end = to; // "this box runs to the end"
      } else if (size32 === 1) {
        // a 64-bit size above 4 GB cannot be a valid upload
        if (to - pos >= 16 && view.getUint32(pos + 8) === 0) {
          header = 16;
          end = pos + view.getUint32(pos + 12);
        }
      } else {
        end = pos + size32;
      }
    }
    if (end < pos + header || end > to) {
      if (tolerant) break;
      throw new Malformed();
    }
    boxes.push({ type: text4(b, pos + 4), start: pos, header, end });
    pos = end;
  }
  return boxes;
}

const payload = (box: Box) => box.start + box.header;
const kids = (b: Uint8Array, view: DataView, box: Box, budget: { left: number }) => readBoxes(b, view, payload(box), box.end, budget);
const find = (boxes: Box[], type: string) => boxes.find((x) => x.type === type);

const ALLOWED_BRANDS = new Set(["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "dash", "qt  "]);
const PLAYABLE_CODECS = new Set(["avc1", "avc3", "vp09", "av01"]);
/** Boxes that only carry notes, padding or vendor data: nothing in them is needed to play the video. */
const NOTE_BOXES = new Set(["udta", "meta"]);
const PADDING_BOXES = new Set(["free", "skip"]);
/** The only boxes allowed at the top level of a progressive or fragmented file; anything else is blanked. */
const TOP_LEVEL_BOXES = new Set(["ftyp", "styp", "moov", "mdat", "moof", "sidx", "ssix", "mfra", "pdin", "emsg", "prft", "wide", "free", "skip"]);

function brandsOf(b: Uint8Array, ftyp: Box): string[] {
  const p = payload(ftyp);
  if (ftyp.end - p < 8) throw new Malformed();
  const brands = [text4(b, p)];
  for (let at = p + 8; at + 4 <= ftyp.end; at += 4) brands.push(text4(b, at));
  return brands;
}

/** Makes a box harmless in place: its type becomes "free" (when asked) and everything inside it is zeroed. The size field is untouched. */
function blank(b: Uint8Array, box: Box, asFree: boolean): void {
  if (asFree) {
    b[box.start + 4] = 0x66;
    b[box.start + 5] = 0x72;
    b[box.start + 6] = 0x65;
    b[box.start + 7] = 0x65;
  }
  b.fill(0, payload(box), box.end);
}

/** Zeroes the creation and modification dates of a movie, track or media header (they sit right after version and flags). */
function zeroDates(b: Uint8Array, box: Box): void {
  const p = payload(box);
  if (box.end - p < 4) return;
  const version = b[p];
  const length = version === 1 ? 16 : version === 0 ? 8 : 0;
  if (length === 0 || box.end - p < 4 + length) return;
  b.fill(0, p + 4, p + 4 + length);
}

function processMp4(input: Uint8Array): Result<ProcessedVideo> {
  const b = input.slice();
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const budget = { left: MAX_BOXES };

  // Anything after the last whole box (some cameras append extra data there) is cut off and not stored.
  const top = readBoxes(b, view, 0, b.length, budget, true);
  const fileEnd = top.length > 0 ? top[top.length - 1].end : 0;
  if (top.length === 0 || top[0].type !== "ftyp") return fail(MSG_VIDEO_TYPE);
  if (!brandsOf(b, top[0]).some((x) => ALLOWED_BRANDS.has(x))) return fail(MSG_VIDEO_TYPE);
  const movies = top.filter((x) => x.type === "moov");
  if (movies.length !== 1 || !top.some((x) => x.type === "mdat")) return fail(MSG_BAD_VIDEO);

  const movie = movies[0];
  const movieKids = kids(b, view, movie, budget);
  const mvhd = find(movieKids, "mvhd");
  if (!mvhd) return fail(MSG_BAD_VIDEO);

  const toBlank: Array<[Box, boolean]> = [];
  const toZeroDates: Box[] = [mvhd];
  const note = (boxes: Box[]) => {
    for (const x of boxes) {
      if (NOTE_BOXES.has(x.type)) toBlank.push([x, true]);
      else if (PADDING_BOXES.has(x.type)) toBlank.push([x, false]);
    }
  };
  for (const x of top) {
    if (!TOP_LEVEL_BOXES.has(x.type)) toBlank.push([x, true]); // includes uuid, udta, meta
    else if (PADDING_BOXES.has(x.type)) toBlank.push([x, false]);
  }
  note(movieKids);

  let videoTracks = 0;
  for (const trak of movieKids.filter((x) => x.type === "trak")) {
    const trakKids = kids(b, view, trak, budget);
    note(trakKids);
    const tkhd = find(trakKids, "tkhd");
    if (tkhd) toZeroDates.push(tkhd);
    const mdia = find(trakKids, "mdia");
    if (!mdia) continue;
    const mdiaKids = kids(b, view, mdia, budget);
    const mdhd = find(mdiaKids, "mdhd");
    if (mdhd) toZeroDates.push(mdhd);
    const hdlr = find(mdiaKids, "hdlr");
    if (!hdlr || hdlr.end - payload(hdlr) < 12 || text4(b, payload(hdlr) + 8) !== "vide") continue;

    const minf = find(mdiaKids, "minf");
    const stbl = minf && find(kids(b, view, minf, budget), "stbl");
    const stsd = stbl && find(kids(b, view, stbl, budget), "stsd");
    if (!stsd || stsd.end - payload(stsd) < 16) throw new Malformed();
    if (!PLAYABLE_CODECS.has(text4(b, payload(stsd) + 12))) return fail(MSG_VIDEO_CODEC);
    videoTracks++;
  }
  if (videoTracks === 0) return fail(MSG_NO_VIDEO_TRACK);

  // Only now, with the file accepted, is anything changed.
  for (const [box, asFree] of toBlank) blank(b, box, asFree);
  for (const box of toZeroDates) zeroDates(b, box);
  return ok({ data: fileEnd < b.length ? b.slice(0, fileEnd) : b, format: "mp4", mime: VIDEO_MIME.mp4 });
}

// ---------- WebM ----------

type Element = { id: number; start: number; header: number; end: number };

/** An element id (1-4 bytes, marker bits kept) at `at`, or null. */
function readId(b: Uint8Array, at: number): { id: number; len: number } | null {
  if (at >= b.length) return null;
  const first = b[at];
  let len = 1;
  while (len <= 4 && (first & (0x80 >> (len - 1))) === 0) len++;
  if (len > 4 || at + len > b.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + b[at + i];
  return { id, len };
}

/** A data size (1-8 bytes). size is null for the reserved "unknown size". */
function readSize(b: Uint8Array, at: number): { size: number | null; len: number } | null {
  if (at >= b.length) return null;
  const first = b[at];
  let len = 1;
  while (len <= 8 && (first & (0x80 >> (len - 1))) === 0) len++;
  if (len > 8 || at + len > b.length) return null;
  let value = first & (0xff >> len);
  let allOnes = value === 0xff >> len;
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[at + i];
    if (b[at + i] !== 0xff) allOnes = false;
  }
  if (allOnes) return { size: null, len };
  if (value > 2 ** 40) return null;
  return { size: value, len };
}

const ID_EBML = 0x1a45dfa3;
const ID_DOCTYPE = 0x4282;
const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_TRACKS = 0x1654ae6b;
const ID_TRACK_ENTRY = 0xae;
const ID_TRACK_NAME = 0x536e;
const ID_VOID = 0xec;
// Elements that only carry notes: tags, attachments, chapters; title, writing software, date; the name of a track.
const SEGMENT_NOTES = new Set([0x1254c367, 0x1941a469, 0x1043a770]);
const INFO_NOTES = new Set([0x7ba9, 0x4d80, 0x5741, 0x4461]);

/**
 * The elements that fill [from, to), each with a known size. An element whose size is "unknown" is only allowed when
 * `stopAtUnknown` is set (a live recording): the list then ends there, since nothing after it can be located.
 */
function readElements(b: Uint8Array, from: number, to: number, stopAtUnknown: boolean, budget: { left: number }): Element[] {
  const out: Element[] = [];
  let pos = from;
  while (pos < to) {
    if (--budget.left < 0) throw new Malformed();
    const id = readId(b, pos);
    const size = id && readSize(b, pos + id.len);
    if (!id || !size) throw new Malformed();
    if (size.size === null) {
      if (stopAtUnknown) return out;
      throw new Malformed();
    }
    const header = id.len + size.len;
    const end = pos + header + size.size;
    if (end > to) throw new Malformed();
    out.push({ id: id.id, start: pos, header, end });
    pos = end;
  }
  return out;
}

/** Overwrites an element with an EBML "Void" element of exactly the same length, so nothing after it moves. */
function voidElement(b: Uint8Array, el: Element): void {
  const total = el.end - el.start;
  for (let sizeLen = 1; sizeLen <= 8; sizeLen++) {
    const payloadLen = total - 1 - sizeLen;
    if (payloadLen < 0) return;
    if (payloadLen > 2 ** (7 * sizeLen) - 2) continue;
    b.fill(0, el.start, el.end);
    b[el.start] = ID_VOID;
    let rest = payloadLen;
    for (let i = sizeLen - 1; i >= 0; i--) {
      b[el.start + 1 + i] = rest % 256;
      rest = Math.floor(rest / 256);
    }
    b[el.start + 1] |= 0x80 >> (sizeLen - 1);
    return;
  }
}

function processWebm(input: Uint8Array): Result<ProcessedVideo> {
  const b = input.slice();
  const budget = { left: MAX_BOXES };
  const header = readId(b, 0);
  if (!header || header.id !== ID_EBML) return fail(MSG_VIDEO_TYPE);
  const headerSize = readSize(b, header.len);
  if (!headerSize || headerSize.size === null || headerSize.size > 4096) return fail(MSG_BAD_VIDEO);
  const bodyStart = header.len + headerSize.len;
  const bodyEnd = bodyStart + headerSize.size;
  if (bodyEnd > b.length) return fail(MSG_BAD_VIDEO);

  let docType: string | null = null;
  for (const el of readElements(b, bodyStart, bodyEnd, false, budget)) {
    if (el.id === ID_DOCTYPE) docType = String.fromCharCode(...b.subarray(el.start + el.header, el.end));
  }
  if (docType !== "webm") return fail(MSG_VIDEO_TYPE);

  const segment = readId(b, bodyEnd);
  if (!segment || segment.id !== ID_SEGMENT) return fail(MSG_BAD_VIDEO);
  const segmentSize = readSize(b, bodyEnd + segment.len);
  if (!segmentSize) return fail(MSG_BAD_VIDEO);
  const segmentStart = bodyEnd + segment.len + segmentSize.len;
  // A recording made in the browser leaves the size open; a finished file states it, and it must be exact.
  if (segmentSize.size !== null && segmentStart + segmentSize.size !== b.length) return fail(MSG_BAD_VIDEO);
  if (segmentStart >= b.length) return fail(MSG_BAD_VIDEO);

  // Clean what can be found: the top-level elements of the segment (up to a live recording's open-ended cluster).
  const toVoid: Element[] = [];
  for (const el of readElements(b, segmentStart, b.length, true, budget)) {
    if (SEGMENT_NOTES.has(el.id)) toVoid.push(el);
    else if (el.id === ID_INFO) {
      for (const child of readElements(b, el.start + el.header, el.end, false, budget)) if (INFO_NOTES.has(child.id)) toVoid.push(child);
    } else if (el.id === ID_TRACKS) {
      for (const entry of readElements(b, el.start + el.header, el.end, false, budget)) {
        if (entry.id !== ID_TRACK_ENTRY) continue;
        for (const child of readElements(b, entry.start + entry.header, entry.end, false, budget)) if (child.id === ID_TRACK_NAME) toVoid.push(child);
      }
    }
  }
  for (const el of toVoid) voidElement(b, el);
  return ok({ data: b, format: "webm", mime: VIDEO_MIME.webm });
}

/**
 * Checks an uploaded video by its real bytes and returns the cleaned copy to store (the input is not changed).
 * Never throws: every problem comes back as words for the maker.
 */
export function processVideo(input: Uint8Array): Result<ProcessedVideo> {
  if (input.length === 0) return fail(MSG_EMPTY_FILE);
  if (input.length > MEDIA_LIMITS.videoBytes) return fail(MSG_VIDEO_TOO_BIG);
  const format = sniffVideo(input);
  if (format === null) return fail(MSG_VIDEO_TYPE);
  try {
    return format === "mp4" ? processMp4(input) : processWebm(input);
  } catch {
    return fail(MSG_BAD_VIDEO);
  }
}
