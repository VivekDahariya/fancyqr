// Converts between the 22-character share token (base64url of 16 random bytes) and its 16 bytes.
// Plain arithmetic, no Buffer, so it also runs in the browser.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const TOKEN_LENGTH = 22;
export const TOKEN_BYTES = 16;

/** Returns the 16 bytes, or null unless the token is exactly the canonical form of 16 bytes. */
export function tokenToBytes(token: unknown): Uint8Array | null {
  if (typeof token !== "string" || token.length !== TOKEN_LENGTH) return null;
  const out: number[] = [];
  let acc = 0;
  let accBits = 0;
  for (let i = 0; i < token.length; i++) {
    const v = ALPHABET.indexOf(token[i]);
    if (v < 0) return null;
    acc = (acc << 6) | v;
    accBits += 6;
    while (accBits >= 8) {
      accBits -= 8;
      out.push((acc >> accBits) & 0xff);
    }
    acc &= (1 << accBits) - 1;
  }
  // 22 characters carry 132 bits; the last 4 must be zero or the token is not canonical.
  if (out.length !== TOKEN_BYTES || acc !== 0) return null;
  return Uint8Array.from(out);
}

/** Returns the 22-character token for 16 bytes, or null if the input is not 16 bytes. */
export function bytesToToken(bytes: Uint8Array): string | null {
  if (!(bytes instanceof Uint8Array) || bytes.length !== TOKEN_BYTES) return null;
  let s = "";
  let acc = 0;
  let accBits = 0;
  for (let i = 0; i < bytes.length; i++) {
    acc = (acc << 8) | bytes[i];
    accBits += 8;
    while (accBits >= 6) {
      accBits -= 6;
      s += ALPHABET[(acc >> accBits) & 63];
    }
    acc &= (1 << accBits) - 1;
  }
  if (accBits > 0) s += ALPHABET[(acc << (6 - accBits)) & 63];
  return s;
}
