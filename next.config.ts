import type { NextConfig } from "next";
import { securityHeaders, uploadOriginFromEnv } from "./src/lib/security/headers.ts";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    const production = process.env.NODE_ENV === "production";
    return [{ source: "/:path*", headers: securityHeaders({ production, scriptInline: true, uploadOrigin: uploadOriginFromEnv(process.env, production) }) }];
  },
};

export default nextConfig;
