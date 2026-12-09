import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/auth/cookie-name.ts";

// Optimistic check only: is a session cookie present? Real authorization happens in
// getCurrentUser() / the data layer, never here (the Next.js docs say Proxy is not a full auth solution).
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
