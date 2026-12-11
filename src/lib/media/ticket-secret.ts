/**
 * The key that signs viewer tickets. In production it must be set (MEDIA_TICKET_SECRET, at least 32
 * characters, random, kept private) - without it nothing is signed, so a missing key stops viewers
 * from opening surprises instead of silently using a guessable one. Outside production a fixed
 * development key is used so `npm run dev` works with no setup; it protects nothing.
 */
export const DEV_TICKET_SECRET = "fancyqr-dev-only-media-ticket-secret-do-not-use-in-production";
export const MIN_SECRET_LENGTH = 32;

export const MSG_SECRET_MISSING = `MEDIA_TICKET_SECRET must be set to at least ${MIN_SECRET_LENGTH} random characters in production.`;

export function resolveTicketSecret(env: { NODE_ENV?: string; MEDIA_TICKET_SECRET?: string }): string {
  const secret = env.MEDIA_TICKET_SECRET;
  const usable = typeof secret === "string" && secret.trim().length >= MIN_SECRET_LENGTH;
  if (env.NODE_ENV === "production") {
    if (!usable) throw new Error(MSG_SECRET_MISSING);
    return secret;
  }
  return usable ? secret : DEV_TICKET_SECRET;
}

export function getTicketSecret(): string {
  return resolveTicketSecret(process.env);
}
