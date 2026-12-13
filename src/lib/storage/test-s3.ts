import { createHash, createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

// A small stand-in for an S3 / R2 bucket, for tests only. It does NOT trust the signature: it recomputes AWS Signature
// Version 4 itself (with node:crypto, independently of the library that signs) and refuses any request whose signature,
// signed headers, scope or expiry is wrong, the way the real service does.

export type FakeRequest = { method: string; key: string; mode: "header" | "query" | "none"; accepted: boolean; contentType: string | null };
export type FakeS3 = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  objects: Map<string, { data: Buffer; contentType: string | null }>;
  requests: FakeRequest[];
  /** The next `n` requests answer with this status without doing anything. */
  failNext(n: number, status: number): void;
  /** When true, a ranged read is answered with the whole file (status 200), as a storage that ignores Range would. */
  ignoreRange: boolean;
  /** Moves the server's clock, in seconds. */
  advanceClock(sec: number): void;
  close(): Promise<void>;
};

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

function canonicalQuery(params: URLSearchParams, skip?: string): string {
  return [...params.entries()]
    .filter(([k]) => k !== skip)
    .map(([k, v]) => [enc(k), enc(v)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

function signatureFor(secret: string, date: string, region: string, service: string, stringToSign: string): string {
  const kDate = hmac("AWS4" + secret, date.slice(0, 8));
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, "aws4_request");
  return createHmac("sha256", kSigning).update(stringToSign).digest("hex");
}

export async function startFakeS3(options: { bucket?: string; accessKeyId?: string; secretAccessKey?: string } = {}): Promise<FakeS3> {
  const bucket = options.bucket ?? "test-bucket";
  const accessKeyId = options.accessKeyId ?? "AKIATESTKEY0000000000";
  const secretAccessKey = options.secretAccessKey ?? "test-secret-key-0123456789abcdefghijklmnop";
  const objects = new Map<string, { data: Buffer; contentType: string | null }>();
  const requests: FakeRequest[] = [];
  let failures = 0;
  let failStatus = 500;
  let clockOffsetSec = 0;
  const fakeState = { ignoreRange: false };
  const now = () => Date.now() + clockOffsetSec * 1000;

  /** "ok", or why the signature is not acceptable. */
  function verify(req: IncomingMessage, url: URL): { mode: FakeRequest["mode"]; problem: string | null } {
    const header = req.headers.authorization;
    const isQuery = url.searchParams.has("X-Amz-Signature");
    if (!header && !isQuery) return { mode: "none", problem: "unsigned" };
    let credential: string, signedHeaders: string, signature: string, amzDate: string, payloadHash: string;
    let query: string;
    if (isQuery) {
      const p = url.searchParams;
      if (p.get("X-Amz-Algorithm") !== "AWS4-HMAC-SHA256") return { mode: "query", problem: "algorithm" };
      credential = p.get("X-Amz-Credential") ?? "";
      signedHeaders = p.get("X-Amz-SignedHeaders") ?? "";
      signature = p.get("X-Amz-Signature") ?? "";
      amzDate = p.get("X-Amz-Date") ?? "";
      payloadHash = "UNSIGNED-PAYLOAD";
      query = canonicalQuery(p, "X-Amz-Signature");
      const expires = Number(p.get("X-Amz-Expires"));
      const issued = Date.UTC(+amzDate.slice(0, 4), +amzDate.slice(4, 6) - 1, +amzDate.slice(6, 8), +amzDate.slice(9, 11), +amzDate.slice(11, 13), +amzDate.slice(13, 15));
      if (!Number.isFinite(expires) || expires < 1 || expires > 604800) return { mode: "query", problem: "expires" };
      if (now() > issued + expires * 1000) return { mode: "query", problem: "expired" };
      if (issued > now() + 5 * 60 * 1000) return { mode: "query", problem: "from the future" };
    } else {
      const m = /^AWS4-HMAC-SHA256 Credential=([^,]+), SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(header ?? "");
      if (!m) return { mode: "header", problem: "malformed Authorization" };
      [, credential, signedHeaders, signature] = m;
      amzDate = String(req.headers["x-amz-date"] ?? "");
      payloadHash = String(req.headers["x-amz-content-sha256"] ?? "");
      query = canonicalQuery(url.searchParams);
    }
    const mode = isQuery ? "query" : "header";
    const [akid, date, region, service, term] = credential.split("/");
    if (akid !== accessKeyId) return { mode, problem: "unknown access key" };
    if (region !== "auto" || service !== "s3" || term !== "aws4_request" || date !== amzDate.slice(0, 8)) return { mode, problem: "bad scope" };
    const names = signedHeaders.split(";");
    if (!names.includes("host")) return { mode, problem: "host not signed" };
    const canonicalHeaders = names.map((n) => `${n}:${String(req.headers[n] ?? "").trim().replace(/\s+/g, " ")}\n`).join("");
    const canonicalPath = url.pathname.split("/").map(enc).join("/");
    const canonical = [req.method, canonicalPath, query, canonicalHeaders, signedHeaders, payloadHash].join("\n");
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, `${date}/${region}/${service}/aws4_request`, sha256(canonical)].join("\n");
    return { mode, problem: signatureFor(secretAccessKey, date, region, service, stringToSign) === signature ? null : "signature mismatch" };
  }

  async function body(req: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return Buffer.concat(chunks);
  }

  function reply(res: ServerResponse, status: number, headers: Record<string, string | number> = {}, data?: Buffer) {
    res.writeHead(status, headers);
    res.end(data);
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://fake");
    const parts = url.pathname.split("/").filter((p) => p !== "");
    const key = decodeURIComponent(parts[1] ?? "");
    const record: FakeRequest = { method: req.method ?? "", key, mode: "none", accepted: false, contentType: null };
    requests.push(record);
    try {
      const data = await body(req);
      if (failures > 0) {
        failures--;
        return reply(res, failStatus);
      }
      // Real S3-compatible services (S3, R2, Tigris) refuse a write that arrives without a Content-Length (HTTP 411).
      if (req.method === "PUT" && req.headers["content-length"] === undefined) {
        return reply(res, 411, { "Content-Type": "application/xml" }, Buffer.from("<Error><Code>MissingContentLength</Code><Message>You must provide the Content-Length HTTP header.</Message></Error>"));
      }
      const verdict = verify(req, url);
      record.mode = verdict.mode;
      if (verdict.problem !== null) return reply(res, 403, { "Content-Type": "application/xml" }, Buffer.from(`<Error><Code>SignatureDoesNotMatch</Code><Message>${verdict.problem}</Message></Error>`));
      if (parts[0] !== bucket || parts.length !== 2) return reply(res, 404);
      record.accepted = true;
      record.contentType = String(req.headers["content-type"] ?? "") || null;
      if (req.method === "PUT") {
        objects.set(key, { data, contentType: record.contentType });
        return reply(res, 200, { ETag: '"x"' });
      }
      if (req.method === "DELETE") {
        objects.delete(key);
        return reply(res, 204);
      }
      const obj = objects.get(key);
      if (!obj) return reply(res, 404);
      if (req.method === "HEAD") return reply(res, 200, { "Content-Length": obj.data.length });
      if (req.method === "GET") {
        const range = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ""));
        if (!range || fakeState.ignoreRange) return reply(res, 200, { "Content-Length": obj.data.length }, obj.data);
        const start = Number(range[1]);
        const end = Math.min(Number(range[2]), obj.data.length - 1);
        if (start >= obj.data.length) return reply(res, 416, { "Content-Range": `bytes */${obj.data.length}` });
        const part = obj.data.subarray(start, end + 1);
        return reply(res, 206, { "Content-Length": part.length, "Content-Range": `bytes ${start}-${end}/${obj.data.length}` }, part);
      }
      return reply(res, 405);
    } catch {
      if (!res.headersSent) reply(res, 500);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    endpoint: `http://127.0.0.1:${port}`,
    bucket,
    accessKeyId,
    secretAccessKey,
    objects,
    requests,
    get ignoreRange() {
      return fakeState.ignoreRange;
    },
    set ignoreRange(v: boolean) {
      fakeState.ignoreRange = v;
    },
    failNext(n, status) {
      failures = n;
      failStatus = status;
    },
    advanceClock(sec) {
      clockOffsetSec += sec;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
