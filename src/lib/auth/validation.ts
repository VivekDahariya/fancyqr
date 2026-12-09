export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const EMAIL_MAX = 254;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
const LOGIN_PASSWORD_MAX = 1024; // matches the cap in hashPassword

/** Trims and lowercases, so "A@x.com" and "a@x.com" can never be two accounts. */
export function parseEmail(input: unknown): Result<string> {
  if (typeof input !== "string") {
    return { ok: false, error: "Enter your email address." };
  }
  const email = input.trim().toLowerCase();
  // Length is checked before the regex so the regex never sees huge input.
  if (email.length > EMAIL_MAX || !EMAIL_RE.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }
  return { ok: true, value: email };
}

/** Rules for choosing a password (signup / change password). */
export function parseNewPassword(input: unknown): Result<string> {
  if (typeof input !== "string") {
    return { ok: false, error: "Enter a password." };
  }
  if (input.length < PASSWORD_MIN || input.length > PASSWORD_MAX) {
    return {
      ok: false,
      error: `Password must be ${PASSWORD_MIN}-${PASSWORD_MAX} characters.`,
    };
  }
  if (input.trim().length === 0) {
    return { ok: false, error: "Password can't be only spaces." };
  }
  return { ok: true, value: input };
}

/** Login must not apply signup rules, or older/weaker passwords would be locked out. */
export function parseLoginPassword(input: unknown): Result<string> {
  if (typeof input !== "string" || input.length === 0 || input.length > LOGIN_PASSWORD_MAX) {
    return { ok: false, error: "Enter your password." };
  }
  return { ok: true, value: input };
}

export function parseSignup(input: {
  email: unknown;
  password: unknown;
}): Result<{ email: string; password: string }> {
  const email = parseEmail(input.email);
  if (!email.ok) return email;
  const password = parseNewPassword(input.password);
  if (!password.ok) return password;
  return { ok: true, value: { email: email.value, password: password.value } };
}
