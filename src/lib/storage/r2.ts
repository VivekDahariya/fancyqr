import { AwsClient } from "aws4fetch";
import type { R2Config } from "./config.ts";
import { isValidKey, type Storage, type UploadTarget } from "./types.ts";

const CONTENT_TYPE = /^[a-z]+\/[a-z0-9][a-z0-9.+-]*$/;
/** Longest time a signed upload address may live. */
export const MAX_PRESIGN_SEC = 3600;

const emptyStream = () => new ReadableStream<Uint8Array>({ start: (c) => c.close() });

/**
 * Files in a Cloudflare R2 bucket (or any S3-compatible bucket), over plain HTTPS with signed requests.
 * Keys are the same server-chosen keys the local folder uses and are checked before any request is made.
 */
export function createR2Storage(config: R2Config): Storage {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
    // A short, bounded retry for hiccups (5xx / 429); never the library's default of ten.
    retries: 2,
    initRetryMs: 100,
  });

  function urlFor(key: string): string {
    if (!isValidKey(key)) throw new Error("Invalid storage key.");
    return `${config.endpoint}/${config.bucket}/${key}`;
  }

  /** Frees the connection of a response whose body is not wanted. */
  async function drop(res: Response): Promise<void> {
    try {
      await res.body?.cancel();
    } catch {
      /* nothing to free */
    }
  }

  async function failed(what: string, res: Response): Promise<never> {
    await drop(res);
    throw new Error(`Storage ${what} failed (HTTP ${res.status}).`);
  }

  return {
    async put(key, data) {
      const res = await client.fetch(urlFor(key), { method: "PUT", body: data as BodyInit });
      if (!res.ok) await failed("write", res);
      await drop(res);
    },

    async stat(key) {
      const res = await client.fetch(urlFor(key), { method: "HEAD" });
      if (res.status === 404) return null;
      if (!res.ok) return failed("lookup", res);
      const size = Number(res.headers.get("content-length"));
      if (!Number.isSafeInteger(size) || size < 0) throw new Error("Storage lookup returned no size.");
      return { size };
    },

    async read(key, range) {
      const url = urlFor(key);
      const headers: Record<string, string> = {};
      if (range !== undefined) {
        const { start, end } = range;
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) throw new RangeError("Invalid byte range.");
        headers.Range = `bytes=${start}-${end}`;
      }
      const res = await client.fetch(url, { method: "GET", headers });
      if (res.status === 404) {
        await drop(res);
        return null;
      }
      if (res.status === 416) {
        await drop(res);
        throw new RangeError("Range starts beyond the end of the file.");
      }
      // A storage that ignored the range would send the whole file as if it were the part: never pass that on.
      if (range !== undefined && res.status !== 206) {
        await drop(res);
        throw new Error(`Storage did not honour the byte range (HTTP ${res.status}).`);
      }
      if (!res.ok) return failed("read", res);
      return res.body ?? emptyStream();
    },

    async remove(key) {
      const res = await client.fetch(urlFor(key), { method: "DELETE" });
      if (!res.ok && res.status !== 404) await failed("delete", res);
      await drop(res);
    },

    async presignUpload(key, { size, contentType, expiresSec }): Promise<UploadTarget> {
      if (!Number.isSafeInteger(size) || size < 1) throw new Error("Invalid upload size.");
      if (!CONTENT_TYPE.test(contentType)) throw new Error("Invalid content type.");
      if (!Number.isInteger(expiresSec) || expiresSec < 1 || expiresSec > MAX_PRESIGN_SEC) throw new Error("Invalid expiry.");
      const url = new URL(urlFor(key));
      url.searchParams.set("X-Amz-Expires", String(expiresSec));
      // Content-Length and Content-Type are part of the signature (allHeaders), so storage itself refuses any other size or type.
      const signed = await client.sign(url.toString(), {
        method: "PUT",
        headers: { "Content-Length": String(size), "Content-Type": contentType },
        aws: { signQuery: true, allHeaders: true },
      });
      // The browser adds Content-Length itself from the file it sends; only the type must be sent by hand.
      return { url: signed.url, method: "PUT", headers: { "Content-Type": contentType } };
    },
  };
}
