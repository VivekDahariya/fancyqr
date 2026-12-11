// The security headers every response from the site carries. One place, so the list can be read and tested as a whole.
// next.config.ts applies them; nothing else sets the site-wide policy.

import { parseEndpoint } from "../storage/config.ts";

export type Header = { key: string; value: string };

/**
 * The one outside address the browser may talk to: the storage bucket that big files are uploaded to directly.
 * Taken from the same R2_ENDPOINT the server uses; a missing or invalid value means no outside address at all.
 */
export function uploadOriginFromEnv(env: Readonly<Record<string, string | undefined>>, production: boolean): string | undefined {
  const raw = (env.R2_ENDPOINT ?? "").trim();
  if (raw === "") return undefined;
  try {
    return parseEndpoint(raw, production);
  } catch {
    return undefined;
  }
}

/**
 * What the pages may load and do. Everything comes from the site itself: fonts are self-hosted, there are no
 * third-party scripts, images or frames. The few extras are named where they are needed:
 * - blob: images and videos are the maker's own pictures and videos shown right after they are chosen
 * - the scan worker is the site's own script file
 * - inline styles: the slides are positioned and coloured with style attributes
 * - uploadOrigin: the storage bucket the browser sends big files to (connect-src only: nothing may be loaded from it)
 * Pass scriptInline: true only if the framework's own inline scripts need to run (see next.config.ts).
 */
export function contentSecurityPolicy(options: { scriptInline: boolean; uploadOrigin?: string }): string {
  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", ...(options.scriptInline ? ["'unsafe-inline'"] : [])]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "blob:", "data:"]],
    ["media-src", ["'self'", "blob:"]],
    ["font-src", ["'self'"]],
    ["connect-src", ["'self'", ...(options.uploadOrigin ? [options.uploadOrigin] : [])]],
    ["worker-src", ["'self'"]],
    ["manifest-src", ["'self'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
}

/** Permissions the pages may use. The camera is for scanning a QR; nothing else is ever needed. */
export const PERMISSIONS_POLICY = [
  "camera=(self)",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "serial=()",
  "interest-cohort=()",
].join(", ");

/**
 * production: the policy that blocks mixed content and the HTTPS-only rule only make sense on the real site; on a
 * developer's laptop the framework's own tools need more room, so only the harmless headers are sent there.
 */
export function securityHeaders(options: { production: boolean; scriptInline: boolean; uploadOrigin?: string }): Header[] {
  const headers: Header[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "no-referrer" },
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "X-DNS-Prefetch-Control", value: "off" },
  ];
  if (options.production) {
    headers.push({ key: "Content-Security-Policy", value: `${contentSecurityPolicy({ scriptInline: options.scriptInline, uploadOrigin: options.uploadOrigin })}; upgrade-insecure-requests` });
    headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
  }
  return headers;
}
