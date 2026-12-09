// "__Host-" makes browsers require Secure + Path=/ + no Domain attribute, so the cookie
// cannot be set or overridden by a sibling subdomain. Only usable over https, hence prod only.
// Kept free of server-only imports so src/proxy.ts can use it too.
export const SESSION_COOKIE =
  process.env.NODE_ENV === "production"
    ? "__Host-fancyqr_session"
    : "fancyqr_session";
