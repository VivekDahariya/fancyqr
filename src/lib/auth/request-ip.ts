import "server-only";
import { headers } from "next/headers";
import { parseClientIp } from "./ip.ts";

export async function getClientIp(): Promise<string> {
  const h = await headers();
  return parseClientIp(h.get("x-real-ip"), h.get("x-forwarded-for"));
}
