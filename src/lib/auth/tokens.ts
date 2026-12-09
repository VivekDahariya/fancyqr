import { createHash, randomBytes, randomUUID } from "node:crypto";

const SESSION_TOKEN_BYTES = 32; // 256-bit
const SHARE_TOKEN_BYTES = 16; // 128-bit

// base64url (no padding): 32 bytes -> 43 chars, 16 bytes -> 22 chars
const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

function randomToken(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

/** SHA-256 hex. Used for session tokens, which are already high-entropy. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The raw token goes in the cookie; only tokenHash is stored in the database. */
export function newSessionToken(): { token: string; tokenHash: string } {
  const token = randomToken(SESSION_TOKEN_BYTES);
  return { token, tokenHash: hashToken(token) };
}

/** Unguessable public share-link token (stored as-is so owners can re-show it). */
export function newShareToken(): string {
  return randomToken(SHARE_TOKEN_BYTES);
}

/** Random row id. Never sequential, never derived from user data. */
export function newId(): string {
  return randomUUID();
}

export function isSessionToken(value: unknown): value is string {
  return typeof value === "string" && SESSION_TOKEN_RE.test(value);
}

export function isShareToken(value: unknown): value is string {
  return typeof value === "string" && SHARE_TOKEN_RE.test(value);
}
