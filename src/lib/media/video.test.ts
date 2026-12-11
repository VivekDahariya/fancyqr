import { test } from "node:test";
import assert from "node:assert/strict";
import { MEDIA_LIMITS } from "./config.ts";
import { MSG_EMPTY_FILE } from "./messages.ts";
import { DATE, VIDEO_SECRET, box, concat, element, hasText, mp4, u32, walkMp4, webm, UNKNOWN_SIZE, type Mp4Options, type WebmOptions } from "./test-videos.ts";
import { MSG_BAD_VIDEO, MSG_NO_VIDEO_TRACK, MSG_VIDEO_CODEC, MSG_VIDEO_TOO_BIG, MSG_VIDEO_TYPE } from "./video-messages.ts";
import { processVideo, sniffVideo } from "./video.ts";

const run = (data: Uint8Array) => processVideo(data);
function accepted(data: Uint8Array) {
  const r = run(data);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.value;
}
const refusal = (data: Uint8Array) => {
  const r = run(data);
  assert.equal(r.ok, false);
  return r.ok ? "" : r.error;
};
const dateAt = (b: Uint8Array, box: { start: number; header: number }) => {
  const p = box.start + box.header;
  const v1 = b[p] === 1;
  return Array.from(b.subarray(p + 4, p + 4 + (v1 ? 16 : 8)));
};

// ---------- what a file is ----------

test("sniff: MP4/MOV by ftyp, WebM by its header, nothing else", () => {
  assert.equal(sniffVideo(mp4()), "mp4");
  assert.equal(sniffVideo(webm()), "webm");
  for (const x of [new Uint8Array(0), Uint8Array.of(1, 2, 3), new TextEncoder().encode("<script>alert(1)</script>"), Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0)]) assert.equal(sniffVideo(x), null);
});

test("video: empty, wrong type and too large are refused before anything is read", () => {
  assert.equal(refusal(new Uint8Array(0)), MSG_EMPTY_FILE);
  assert.equal(refusal(new TextEncoder().encode("<script>alert(1)</script> but it says .mp4")), MSG_VIDEO_TYPE);
  assert.equal(refusal(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0)), MSG_VIDEO_TYPE);
  assert.equal(refusal(new Uint8Array(MEDIA_LIMITS.videoBytes + 1)), MSG_VIDEO_TOO_BIG);
  assert.ok(sniffVideo(new Uint8Array(MEDIA_LIMITS.videoBytes)) === null);
});

// ---------- MP4 / MOV: accepted shapes ----------

test("mp4: a plain file is accepted, keeps its size and is reported as video/mp4", () => {
  const input = mp4();
  const v = accepted(input);
  assert.equal(v.format, "mp4");
  assert.equal(v.mime, "video/mp4");
  assert.equal(v.data.length, input.length);
});

test("mp4: the input is never changed", () => {
  const input = mp4({ notes: true });
  const copy = input.slice();
  accepted(input);
  assert.deepEqual(input, copy);
});

test("mp4: the movie may come before or after the media data, the data may have a 64-bit size or run to the end", () => {
  for (const o of [{ moovLast: true }, { big: true }, { mdatToEnd: true }, { moovLast: true, big: true }, { version1Dates: true }] as Mp4Options[]) {
    assert.equal(accepted(mp4(o)).format, "mp4", JSON.stringify(o));
  }
});

test("mp4: a media box that runs to the end of the file is kept whole", () => {
  const input = mp4({ mdatToEnd: true });
  const out = accepted(input).data;
  assert.equal(out.length, input.length, "none of the media data is cut off");
  const m = walkMp4(out).find((x) => x.type === "mdat")!;
  assert.equal(m.end, out.length);
  assert.equal(out.subarray(m.start + m.header).length, 300);
});

test("video: a file too short to be a video is not called a broken one", () => {
  assert.equal(refusal(Uint8Array.of(0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70)), MSG_VIDEO_TYPE);
  assert.equal(refusal(Uint8Array.of(0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70, 0, 0, 0)), MSG_VIDEO_TYPE);
});

test("mp4: QuickTime (MOV) files are accepted and stored as video/mp4", () => {
  const v = accepted(mp4({ major: "qt  ", compatible: ["qt  "] }));
  assert.equal(v.mime, "video/mp4");
});

test("mp4: the brand may be any of the known ones, in the major or compatible list", () => {
  for (const major of ["isom", "iso2", "mp41", "mp42", "avc1", "M4V ", "dash"]) assert.ok(run(mp4({ major, compatible: [] })).ok, major);
  assert.ok(run(mp4({ major: "zzzz", compatible: ["zzzz", "mp42"] })).ok, "a known brand among the compatible ones");
});

test("mp4: a video with sound is fine, and so is more than one video track", () => {
  assert.ok(run(mp4({ audioTrack: true })).ok);
  assert.ok(run(mp4({ videoTracks: 2, audioTrack: true })).ok);
});

test("mp4: only codecs browsers play are accepted", () => {
  for (const codec of ["avc1", "avc3", "vp09", "av01"]) assert.ok(run(mp4({ codec })).ok, codec);
  for (const codec of ["hvc1", "hev1", "dvh1", "mp4v", "xxxx", "jpeg"]) assert.equal(refusal(mp4({ codec })), MSG_VIDEO_CODEC, codec);
  assert.equal(refusal(mp4({ videoTracks: 2, audioTrack: false, codec: "hvc1" })), MSG_VIDEO_CODEC);
});

// ---------- MP4 / MOV: refused shapes ----------

test("mp4: not a video, or not an MP4 brand", () => {
  assert.equal(refusal(mp4({ handler: "soun" })), MSG_NO_VIDEO_TRACK, "audio only");
  assert.equal(refusal(mp4({ major: "heic", compatible: ["mif1", "heic"] })), MSG_VIDEO_TYPE, "a picture");
  assert.equal(refusal(mp4({ major: "3gp4", compatible: [] })), MSG_VIDEO_TYPE);
});

test("mp4: a movie without media data, or without a header, or twice, is broken", () => {
  assert.equal(refusal(mp4({ noMdat: true })), MSG_BAD_VIDEO);
  assert.equal(refusal(mp4({ noMvhd: true })), MSG_BAD_VIDEO);
  assert.equal(refusal(concat(mp4(), box("moov"))), MSG_BAD_VIDEO, "two movies");
  assert.equal(refusal(concat(box("ftyp", new TextEncoder().encode("isom"), u32(0)), box("mdat", new Uint8Array(10)))), MSG_BAD_VIDEO, "no movie");
});

test("mp4: the file must start with ftyp", () => {
  const good = mp4();
  const noFtyp = good.subarray(good.length - (good.length - 24)); // drops the first 24 bytes: the ftyp box
  assert.equal(refusal(noFtyp), MSG_VIDEO_TYPE);
  assert.equal(refusal(concat(box("moov"), good)), MSG_VIDEO_TYPE);
});

test("mp4: cut short at any point, it is refused and never throws", () => {
  for (const o of [{}, { notes: true }, { moovLast: true }, { big: true }] as Mp4Options[]) {
    const whole = mp4(o);
    for (let n = 1; n < whole.length; n++) {
      const r = run(whole.subarray(0, n));
      assert.equal(r.ok, false, `${JSON.stringify(o)} cut at ${n}`);
    }
  }
});

test("mp4: boxes that lie about their size are refused", () => {
  const good = mp4();
  const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const moov = walkMp4(good).find((x) => x.type === "moov")!;
  for (const lie of [moov.end - moov.start + 1, 4, 7, 0xffffffff]) {
    const bad = good.slice();
    view(bad).setUint32(moov.start, lie);
    assert.equal(run(bad).ok, false, `moov claims ${lie}`);
  }
  // a child that claims more than its parent holds
  const trak = walkMp4(good).find((x) => x.path === "moov/trak")!;
  const bad = good.slice();
  view(bad).setUint32(trak.start, moov.end - trak.start + 100);
  assert.equal(run(bad).ok, false);
  // a 64-bit size with high bits set
  const big = mp4({ big: true });
  const mdat = walkMp4(big).find((x) => x.type === "mdat")!;
  const huge = big.slice();
  view(huge).setUint32(mdat.start + 8, 1);
  assert.equal(run(huge).ok, false);
});

test("mp4: a video track without a sample description is broken", () => {
  const stripped = concat(box("ftyp", new TextEncoder().encode("isom"), u32(0)), box("moov", box("mvhd", new Uint8Array(100)), box("trak", box("mdia", box("hdlr", u32(0), u32(0), new TextEncoder().encode("vide"), new Uint8Array(20)), box("minf", box("stbl"))))), box("mdat", new Uint8Array(5)));
  assert.equal(refusal(stripped), MSG_BAD_VIDEO);
});

test("mp4: a flood of tiny boxes is refused, not chewed through", () => {
  const tiny = box("free");
  const flood = new Uint8Array(mp4().length + 150_000 * tiny.length);
  flood.set(mp4(), 0);
  for (let i = 0; i < 150_000; i++) flood.set(tiny, mp4().length + i * tiny.length);
  const t = Date.now();
  assert.equal(refusal(flood), MSG_BAD_VIDEO);
  assert.ok(Date.now() - t < 2000);
});

// ---------- MP4 / MOV: cleaning ----------

test("mp4: every note, tag, uuid and padding box loses its contents, in place, and nothing else changes", () => {
  const input = mp4({ notes: true });
  assert.ok(hasText(input, VIDEO_SECRET), "the fixture really carries the secret");
  const out = accepted(input).data;
  assert.equal(out.length, input.length, "no byte moved");
  assert.equal(hasText(out, VIDEO_SECRET), false);
  assert.equal(hasText(out, "12.9716"), false);

  const before = walkMp4(input);
  const after = walkMp4(out);
  assert.equal(after.length, before.length, "the same boxes, in the same places");
  const allowed: Array<[number, number]> = [];
  before.forEach((b, i) => {
    const a = after[i];
    assert.deepEqual([a.path === b.path || a.start === b.start, a.start, a.end, a.header], [true, b.start, b.end, b.header], `${b.path} keeps its place and size`);
    const isNote = ["udta", "meta", "uuid"].includes(b.type);
    const isPadding = ["free", "skip"].includes(b.type);
    if (isNote) assert.equal(a.type, "free", `${b.path} becomes padding`);
    else assert.equal(a.type, b.type, `${b.path} keeps its type`);
    if (isNote || isPadding) {
      assert.ok(out.subarray(a.start + a.header, a.end).every((x) => x === 0), `${b.path} is emptied`);
      allowed.push([b.start + 4, b.end]);
    }
    if (["mvhd", "tkhd", "mdhd"].includes(b.type)) {
      assert.ok(dateAt(input, b).some((x) => x !== 0), "the fixture had dates");
      assert.ok(dateAt(out, a).every((x) => x === 0), `${b.path} dates are cleared`);
      allowed.push([b.start + b.header + 4, b.start + b.header + 4 + (input[b.start + b.header] === 1 ? 16 : 8)]);
    }
  });
  for (let i = 0; i < input.length; i++) {
    if (input[i] !== out[i]) assert.ok(allowed.some(([s, e]) => i >= s && i < e), `byte ${i} changed outside the notes and dates`);
  }
});

test("mp4: dates are cleared in version 1 headers too, and the media data is untouched", () => {
  const mdat = Uint8Array.from({ length: 500 }, (_, i) => (i * 7 + 3) & 255);
  const input = mp4({ version1Dates: true, notes: true, mdat });
  const out = accepted(input).data;
  const box1 = walkMp4(out).find((x) => x.type === "mvhd")!;
  assert.ok(dateAt(out, box1).every((x) => x === 0));
  assert.equal(DATE > 0, true);
  const m = walkMp4(out).find((x) => x.type === "mdat")!;
  assert.deepEqual(out.subarray(m.start + m.header, m.end), mdat);
});

test("mp4: a note box deep in a track is cleaned as well", () => {
  const out = accepted(mp4({ notes: true })).data;
  assert.equal(walkMp4(out).filter((x) => x.path === "moov/trak/udta").length, 0, "turned into padding");
  assert.ok(walkMp4(out).some((x) => x.path === "moov/trak/free"));
});

test("mp4: top-level boxes of unknown kinds are blanked", () => {
  const input = concat(mp4(), box("zzzz", new TextEncoder().encode(VIDEO_SECRET)));
  const out = accepted(input).data;
  assert.equal(out.length, input.length);
  assert.equal(hasText(out, VIDEO_SECRET), false);
  assert.equal(walkMp4(out).at(-1)!.type, "free");
});

test("mp4: anything after the last whole box is cut off and never stored", () => {
  const garbage = new TextEncoder().encode(`${VIDEO_SECRET} appended by a camera`);
  const input = concat(mp4(), garbage);
  const v = accepted(input);
  assert.equal(v.data.length, input.length - garbage.length);
  assert.equal(hasText(v.data, VIDEO_SECRET), false);
  assert.deepEqual(v.data, accepted(mp4()).data, "exactly the file without the extra");
  // eight or more bytes of junk that look like a box header
  const looksLikeBox = concat(mp4(), u32(1_000_000), new TextEncoder().encode("abcd"), garbage);
  assert.equal(accepted(looksLikeBox).data.length, mp4().length);
});

// ---------- WebM ----------

test("webm: a recording (unknown size) and a finished file (exact size) are accepted", () => {
  for (const o of [{}, { segmentSize: "unknown" }, { segmentSize: "exact" }, { clusterUnknown: true }] as WebmOptions[]) {
    const v = accepted(webm(o));
    assert.equal(v.format, "webm", JSON.stringify(o));
    assert.equal(v.mime, "video/webm");
  }
});

test("webm: refused when it is not WebM, has no segment, or states a wrong size", () => {
  assert.equal(refusal(webm({ docType: "matroska" })), MSG_VIDEO_TYPE);
  assert.equal(refusal(webm({ docType: "" })), MSG_VIDEO_TYPE);
  assert.equal(refusal(webm({ noSegment: true })), MSG_BAD_VIDEO);
  assert.equal(refusal(webm({ segmentSize: 10 })), MSG_BAD_VIDEO, "claims less than there is");
  assert.equal(refusal(webm({ segmentSize: 1_000_000 })), MSG_BAD_VIDEO, "claims more than there is");
  assert.equal(refusal(concat(webm({ segmentSize: "exact" }), Uint8Array.of(1, 2, 3))), MSG_BAD_VIDEO, "bytes after a finished file");
});

test("webm: cut short at any point it never throws", () => {
  const whole = webm({ notes: true, segmentSize: "exact" });
  for (let n = 1; n < whole.length; n++) {
    const r = run(whole.subarray(0, n));
    assert.equal(r.ok, false, `cut at ${n}`);
  }
});

test("webm: the header may not hide a second document type or run past the file", () => {
  const bad = concat(Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 0xff), new Uint8Array(20));
  assert.equal(run(bad).ok, false);
  const huge = concat(Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 0x7f, 0xff), new Uint8Array(20));
  assert.equal(run(huge).ok, false);
});

test("webm: tags, attachments, chapters, title, software, date and track names are voided in place", () => {
  const input = webm({ notes: true, segmentSize: "exact" });
  assert.ok(hasText(input, VIDEO_SECRET));
  const out = accepted(input).data;
  assert.equal(out.length, input.length);
  assert.equal(hasText(out, VIDEO_SECRET), false);
  // the codec id (not a note) and the media blocks survive
  assert.ok(hasText(out, "V_VP9"));
  assert.deepEqual(out.subarray(0, 16), input.subarray(0, 16), "the header is untouched");
  // the notes in the info block sit side by side, so they change as one run
  let changedRuns = 0;
  for (let i = 0; i < input.length; i++) if (input[i] !== out[i] && (i === 0 || input[i - 1] === out[i - 1])) changedRuns++;
  assert.equal(changedRuns, 3, "three separate places changed: the notes in the info block, the track name, the tags");
});

test("webm: in a live recording the notes before the first open-ended cluster are still cleaned", () => {
  const out = accepted(webm({ notes: true, clusterUnknown: true })).data;
  // Info and the track name come before the cluster; the tags after it cannot be located, which is the known limit.
  assert.equal(hasText(out, VIDEO_SECRET), true, "the tags after an open-ended cluster remain");
  const withoutTags = accepted(webm({ notes: true })).data;
  assert.equal(hasText(withoutTags, VIDEO_SECRET), false, "with a sized cluster everything is found");
  assert.ok(Buffer.from(out).toString("latin1").split(VIDEO_SECRET).length === 2, "exactly one copy remains: the tags");
});

test("webm: void elements are well-formed and cover exactly the replaced element", () => {
  const input = webm({ notes: true, segmentSize: "exact" });
  const out = accepted(input).data;
  // every 0xEC in the output that replaced something is followed by a size that spans to the end of the old element
  const text = Buffer.from(input).toString("latin1");
  const at = text.indexOf(VIDEO_SECRET);
  assert.ok(at > 0);
  // find the title element: id 7B A9, one-byte size
  const start = input.findIndex((x, i) => x === 0x7b && input[i + 1] === 0xa9 && input[i + 2] === 0x80 + VIDEO_SECRET.length);
  assert.ok(start > 0);
  const total = 3 + VIDEO_SECRET.length;
  assert.equal(out[start], 0xec);
  assert.equal(out[start + 1], 0x80 + (total - 2), "one-byte size covering the rest");
  assert.ok(out.subarray(start + 2, start + total).every((x) => x === 0));
});

// ---------- hostile input ----------

test("video: damaged files are refused or cleaned, never thrown on", () => {
  const seeds = [mp4({ notes: true }), mp4({ moovLast: true, big: true }), webm({ notes: true, segmentSize: "exact" }), webm({ clusterUnknown: true, notes: true })];
  let state = 12345;
  const rnd = () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (const seed of seeds) {
    for (let k = 0; k < 400; k++) {
      const bad = seed.slice();
      const flips = 1 + Math.floor(rnd() * 4);
      for (let f = 0; f < flips; f++) bad[Math.floor(rnd() * bad.length)] = Math.floor(rnd() * 256);
      const r = run(bad);
      if (r.ok) assert.ok(r.value.data.length <= bad.length && r.value.data.length > 0);
    }
  }
});

test("video: random bytes behind a valid-looking start are refused", () => {
  let state = 99;
  const rnd = () => (state = (state * 1103515245 + 12345) & 0x7fffffff) & 255;
  for (const head of [Uint8Array.of(0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d), Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3)]) {
    for (let k = 0; k < 200; k++) {
      const junk = concat(head, Uint8Array.from({ length: 64 }, rnd));
      assert.equal(run(junk).ok, false);
    }
  }
});

test("video: ids and helpers used by the fixtures behave", () => {
  assert.equal(element([0x42, 0x82], new Uint8Array(3)).length, 2 + 1 + 3);
  assert.equal(UNKNOWN_SIZE.length, 8);
});
