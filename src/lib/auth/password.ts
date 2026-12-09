import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";

// scrypt cost (OWASP-recommended: N=2^16, r=8, p=2). The parameters are stored
// inside every hash string, so they can be raised later without breaking old hashes.
const N = 65536;
const R = 8;
const P = 2;
const KEY_LEN = 64;
const SALT_LEN = 16;
const MAX_PASSWORD_LEN = 1024;

function maxmem(n: number, r: number): number {
  return 128 * n * r * 2; // scrypt needs ~128*N*r bytes; allow 2x headroom
}

function scryptAsync(
  password: string,
  salt: Buffer,
  keyLen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLen, options, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

function validLength(password: string): boolean {
  return password.length > 0 && password.length <= MAX_PASSWORD_LEN;
}

export async function hashPassword(password: string): Promise<string> {
  if (!validLength(password)) {
    throw new RangeError("password length out of range");
  }
  const salt = randomBytes(SALT_LEN);
  const key = await scryptAsync(password.normalize("NFKC"), salt, KEY_LEN, {
    N,
    r: R,
    p: P,
    maxmem: maxmem(N, R),
  });
  return [
    "scrypt",
    N,
    R,
    P,
    salt.toString("base64"),
    key.toString("base64"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  if (!validLength(password)) return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nStr, rStr, pStr, saltB64, hashB64] = parts;
  const n = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);
  if (![n, r, p].every(Number.isInteger)) return false;
  if (n < 2 || n > 2 ** 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  const salt = Buffer.from(saltB64, "base64");
  const expected = Buffer.from(hashB64, "base64");
  if (salt.length === 0 || expected.length === 0 || expected.length > 128) {
    return false;
  }
  let actual: Buffer;
  try {
    actual = await scryptAsync(password.normalize("NFKC"), salt, expected.length, {
      N: n,
      r,
      p,
      maxmem: maxmem(n, r),
    });
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
