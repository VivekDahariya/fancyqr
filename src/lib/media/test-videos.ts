// Videos made on the fly for tests, byte by byte (not shipped to users). They are shaped like real files but hold no real video.

export const VIDEO_SECRET = "SECRET-LOCATION-12345";

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
export const u32 = (n: number) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const zeros = (n: number) => new Uint8Array(n);
export const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export const box = (type: string, ...parts: Uint8Array[]): Uint8Array => {
  const body = concat(...parts);
  return concat(u32(8 + body.length), latin1(type), body);
};
const fullBox = (type: string, version: number, ...parts: Uint8Array[]) => box(type, Uint8Array.of(version, 0, 0, 0), ...parts);

export const DATE = 3_700_000_000; // a creation date that is not zero

export type Mp4Options = {
  major?: string;
  compatible?: string[];
  /** The sample entry of the video track (avc1, hvc1, ...). */
  codec?: string;
  /** Handler of the one track: "vide" for video, "soun" for audio. */
  handler?: string;
  /** Add every kind of note box, each holding the secret. */
  notes?: boolean;
  moovLast?: boolean;
  /** Write the media data box with a 64-bit size. */
  big?: boolean;
  /** Write the media data box with size 0 ("to the end of the file"). Only valid last. */
  mdatToEnd?: boolean;
  version1Dates?: boolean;
  videoTracks?: number;
  audioTrack?: boolean;
  mdat?: Uint8Array;
  trailing?: Uint8Array;
  noMdat?: boolean;
  noMvhd?: boolean;
};

export function mp4(o: Mp4Options = {}): Uint8Array {
  const secret = latin1(VIDEO_SECRET + " GPS +12.9716+077.5946");
  const v1 = o.version1Dates === true;
  const dates = v1 ? concat(zeros(4), u32(DATE), zeros(4), u32(DATE)) : concat(u32(DATE), u32(DATE));
  const header = (type: string, rest: Uint8Array) => fullBox(type, v1 ? 1 : 0, dates, rest);
  const track = (handler: string, codec: string) =>
    box(
      "trak",
      header("tkhd", zeros(80)),
      box(
        "mdia",
        header("mdhd", zeros(20)),
        fullBox("hdlr", 0, u32(0), latin1(handler), zeros(12), latin1("Handler\0")),
        box("minf", box("stbl", fullBox("stsd", 0, u32(1), box(codec, zeros(78))))),
      ),
      ...(o.notes ? [box("udta", box("\xa9xyz", secret))] : []),
    );
  const tracks: Uint8Array[] = [];
  for (let i = 0; i < (o.videoTracks ?? (o.handler === "soun" ? 0 : 1)); i++) tracks.push(track("vide", o.codec ?? "avc1"));
  if (o.handler === "soun") tracks.push(track("soun", "mp4a"));
  if (o.audioTrack) tracks.push(track("soun", "mp4a"));

  const moov = box(
    "moov",
    ...(o.noMvhd ? [] : [header("mvhd", zeros(80))]),
    ...tracks,
    ...(o.notes ? [box("udta", box("\xa9xyz", secret)), box("meta", u32(0), box("ilst", secret)), box("free", secret), box("skip", secret)] : []),
  );
  const ftyp = box("ftyp", latin1(o.major ?? "isom"), u32(512), ...(o.compatible ?? ["isom", "iso2", "avc1", "mp41"]).map(latin1));
  const data = o.mdat ?? Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + 11) & 255);
  let mdat: Uint8Array;
  if (o.big) mdat = concat(u32(1), latin1("mdat"), u32(0), u32(16 + data.length), data);
  else if (o.mdatToEnd) mdat = concat(u32(0), latin1("mdat"), data);
  else mdat = box("mdat", data);
  const extras = o.notes ? [box("uuid", zeros(16), secret), box("free", secret), box("udta", secret), box("meta", u32(0), secret)] : [];
  const media = o.noMdat ? [] : [mdat];
  const body = o.moovLast ? [...media, ...extras, moov] : [moov, ...extras, ...media];
  return concat(ftyp, ...body, o.trailing ?? new Uint8Array(0));
}

// ---------- a small independent reader, so the tests do not trust the code they test ----------

export type SeenBox = { path: string; type: string; start: number; header: number; end: number };

const asText = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl"]);

/** Every box with its path, descending into the movie structure. For well-formed input only. */
export function walkMp4(b: Uint8Array, from = 0, to = b.length, prefix = ""): SeenBox[] {
  const out: SeenBox[] = [];
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = from;
  while (pos < to) {
    let size = view.getUint32(pos);
    let header = 8;
    if (size === 1) {
      header = 16;
      size = view.getUint32(pos + 12);
    } else if (size === 0) size = to - pos;
    const type = asText(b, pos + 4);
    const path = prefix ? `${prefix}/${type}` : type;
    out.push({ path, type, start: pos, header, end: pos + size });
    if (CONTAINERS.has(type)) out.push(...walkMp4(b, pos + header, pos + size, path));
    pos += size;
  }
  return out;
}

export const hasText = (b: Uint8Array, s: string) => Buffer.from(b).includes(Buffer.from(s, "latin1"));

// ---------- WebM ----------

const sizeVint = (n: number, len?: number) => {
  const l = len ?? (n < 127 ? 1 : n < 16383 ? 2 : 4);
  const out = new Uint8Array(l);
  let rest = n;
  for (let i = l - 1; i >= 0; i--) {
    out[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  out[0] |= 0x80 >> (l - 1);
  return out;
};
export const UNKNOWN_SIZE = Uint8Array.of(0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff);
export const element = (id: number[], payload: Uint8Array, size?: Uint8Array) => concat(Uint8Array.from(id), size ?? sizeVint(payload.length), payload);

export type WebmOptions = {
  docType?: string;
  /** "unknown" (a live recording), "exact" (a finished file), or a number to state a wrong size. */
  segmentSize?: "unknown" | "exact" | number;
  notes?: boolean;
  noSegment?: boolean;
  clusterUnknown?: boolean;
};

export function webm(o: WebmOptions = {}): Uint8Array {
  const secret = latin1(VIDEO_SECRET);
  const header = element([0x1a, 0x45, 0xdf, 0xa3], concat(element([0x42, 0x82], latin1(o.docType ?? "webm")), element([0x42, 0x87], Uint8Array.of(4))));
  if (o.noSegment) return header;
  const info = element([0x15, 0x49, 0xa9, 0x66], concat(element([0x2a, 0xd7, 0xb1], Uint8Array.of(0x0f, 0x42, 0x40)), ...(o.notes ? [element([0x7b, 0xa9], secret), element([0x4d, 0x80], secret), element([0x57, 0x41], secret), element([0x44, 0x61], zeros(8))] : [])));
  const tracks = element([0x16, 0x54, 0xae, 0x6b], element([0xae], concat(element([0xd7], Uint8Array.of(1)), ...(o.notes ? [element([0x53, 0x6e], secret)] : []), element([0x86], latin1("V_VP9")))));
  const tags = o.notes ? element([0x12, 0x54, 0xc3, 0x67], secret) : new Uint8Array(0);
  const blocks = Uint8Array.from({ length: 200 }, (_, i) => (i * 29 + 5) & 255);
  const clusterBody = concat(element([0xe7], Uint8Array.of(0)), element([0xa3], blocks));
  const cluster = o.clusterUnknown ? concat(Uint8Array.of(0x1f, 0x43, 0xb6, 0x75), UNKNOWN_SIZE, clusterBody) : element([0x1f, 0x43, 0xb6, 0x75], clusterBody);
  // Notes placed after the clusters can only be found when the clusters have a known size.
  const body = concat(info, tracks, cluster, tags);
  const size = o.segmentSize === "unknown" || o.segmentSize === undefined ? UNKNOWN_SIZE : o.segmentSize === "exact" ? sizeVint(body.length, 4) : sizeVint(o.segmentSize, 4);
  return concat(header, Uint8Array.of(0x18, 0x53, 0x80, 0x67), size, body);
}
