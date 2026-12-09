import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { users } from "../../db/schema.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import type { SessionUser } from "./session.ts";
import { newId } from "./tokens.ts";
import {
  parseEmail,
  parseLoginPassword,
  parseSignup,
} from "./validation.ts";

export type AuthResult =
  | { ok: true; user: SessionUser }
  | { ok: false; error: string };

const BAD_CREDENTIALS = "Incorrect email or password.";
const EMAIL_TAKEN = "An account with this email already exists.";

function causeChainMatches(err: unknown, re: RegExp): boolean {
  let e: unknown = err;
  for (let i = 0; i < 6 && e; i++) {
    const msg = e instanceof Error ? e.message : String(e);
    if (re.test(msg)) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

// A throwaway hash (same cost parameters) used when the email is unknown, so an
// unknown-email login does the same amount of work as a real one.
let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword("dummy-" + randomBytes(16).toString("hex"));
  return dummyHash;
}

export async function signUp(
  db: Db,
  input: { email: unknown; password: unknown },
): Promise<AuthResult> {
  const parsed = parseSignup(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const { email, password } = parsed.value;

  const id = newId();
  const passwordHash = await hashPassword(password);
  try {
    // Uniqueness is enforced by the database, so concurrent signups cannot both win.
    await db.insert(users).values({ id, email, passwordHash });
  } catch (err) {
    if (causeChainMatches(err, /UNIQUE/i)) return { ok: false, error: EMAIL_TAKEN };
    throw err;
  }
  return { ok: true, user: { id, email } };
}

export async function logIn(
  db: Db,
  input: { email: unknown; password: unknown },
): Promise<AuthResult> {
  const email = parseEmail(input.email);
  if (!email.ok) return { ok: false, error: email.error };
  const password = parseLoginPassword(input.password);
  if (!password.ok) return { ok: false, error: password.error };

  const rows = await db
    .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, email.value))
    .limit(1);
  const row = rows[0];

  const valid = await verifyPassword(
    password.value,
    row?.passwordHash ?? (await getDummyHash()),
  );
  if (!row || !valid) return { ok: false, error: BAD_CREDENTIALS };
  return { ok: true, user: { id: row.id, email: row.email } };
}
