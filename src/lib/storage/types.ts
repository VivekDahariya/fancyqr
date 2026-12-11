/**
 * Where uploaded files live. One small interface so the local folder used in development can be
 * swapped for a hosted bucket at deploy time without touching the code that uses it.
 * Keys are chosen by the server (never by a user) and must match KEY_PATTERN.
 */
/** Where and how a browser may send one file straight to storage, without passing through this server. */
export type UploadTarget = { url: string; method: "PUT"; headers: Record<string, string> };

export interface Storage {
  /** Stores (or replaces) the whole file. All-or-nothing: a failed write leaves no partial file. */
  put(key: string, data: Uint8Array): Promise<void>;
  /** Size in bytes, or null when there is no such file. */
  stat(key: string): Promise<{ size: number } | null>;
  /**
   * The file (or an inclusive byte range of it) as a stream, or null when there is no such file.
   * end is clamped to the last byte; a start beyond the file throws RangeError.
   */
  read(key: string, range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array> | null>;
  /** Deletes the file. Deleting a file that is not there is not an error. */
  remove(key: string): Promise<void>;
  /**
   * Only on storage a browser can reach. A short-lived address that accepts exactly ONE kind of request: a PUT of
   * exactly `size` bytes with exactly this content type, to exactly this key. Anything else is refused by storage.
   */
  presignUpload?(key: string, options: { size: number; contentType: string; expiresSec: number }): Promise<UploadTarget>;
}

/** Letters, digits, dot, dash and underscore; never starts with a dot, so no "..", no hidden files. */
export const KEY_PATTERN = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}$/;

export function isValidKey(key: unknown): key is string {
  return typeof key === "string" && KEY_PATTERN.test(key);
}
