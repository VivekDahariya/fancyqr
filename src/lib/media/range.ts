// The HTTP Range header, for streaming video and resuming downloads. One range only; anything unusual is
// answered with the whole file, which the standard allows.

export type ByteRange = { start: number; end: number };
export type RangeResult = { kind: "full" } | { kind: "partial"; range: ByteRange } | { kind: "unsatisfiable" };

/**
 * `header` is the Range header value (or null). `size` is the file size in bytes.
 * "bytes=a-b", "bytes=a-" and "bytes=-n" (the last n bytes) are understood; end is clamped to the last byte.
 */
export function parseRange(header: string | null, size: number): RangeResult {
  if (header === null) return { kind: "full" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return { kind: "full" };
  if (size === 0) return { kind: "unsatisfiable" };
  let start: number;
  let end: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (!Number.isSafeInteger(n) || n === 0) return { kind: "unsatisfiable" };
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    const asked = m[2] === "" ? Number.POSITIVE_INFINITY : Number(m[2]);
    if (!Number.isSafeInteger(start) || (m[2] !== "" && !Number.isSafeInteger(asked)) || asked < start) return { kind: "full" };
    if (start >= size) return { kind: "unsatisfiable" };
    end = Math.min(asked, size - 1);
  }
  return { kind: "partial", range: { start, end } };
}
