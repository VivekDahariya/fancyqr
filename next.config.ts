import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security/headers.ts";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders({ production: process.env.NODE_ENV === "production", scriptInline: true }) }];
  },
};

export default nextConfig;
