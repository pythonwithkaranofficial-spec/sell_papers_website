import "server-only";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "./supabase/server";

/**
 * Limits how often one person (account) or device (IP address) can use a route, e.g. 15 coupon checks
 * per 10 minutes. Counting happens in Supabase (migration 0005_rate_limits.sql).
 * Fails open: if the counter is unavailable, the request is allowed — real buyers are never blocked by mistake.
 */
export type Limit = { name: string; windowSeconds: number; max: number };

export const LIMITS = {
  coupon: { name: "coupon", windowSeconds: 600, max: 15 }, // coupon code checks
  quote: { name: "quote", windowSeconds: 60, max: 60 }, // cart price checks
  quoteCoupon: { name: "quote-coupon", windowSeconds: 600, max: 30 }, // cart price checks that include a coupon
  checkout: { name: "checkout", windowSeconds: 600, max: 12 }, // starting payments
  verify: { name: "verify", windowSeconds: 600, max: 40 }, // payment confirmations
  download: { name: "download", windowSeconds: 3600, max: 150 }, // paper downloads (a full bundle is 60 files)
  sample: { name: "sample", windowSeconds: 3600, max: 40 }, // free samples
  favourite: { name: "favourite", windowSeconds: 600, max: 60 }, // heart taps
  feedback: { name: "feedback", windowSeconds: 3600, max: 20 }, // "why didn't you pay?" answers
} satisfies Record<string, Limit>;

/** Visitor's IP address, hashed (we never store raw IPs). */
export function ipKey(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  return "ip:" + crypto.createHash("sha256").update(`${process.env.CRON_SECRET || "cbse"}|${ip}`).digest("hex").slice(0, 24);
}

/** true = allowed. Checks every given subject (e.g. the IP and the account); any one over its limit blocks. */
export async function allow(limit: Limit, ...subjects: (string | null | undefined)[]) {
  const keys = subjects.filter((s): s is string => !!s).map((s) => `${limit.name}:${s}`);
  if (!keys.length) return true;
  try {
    const admin = createAdminClient();
    const results = await Promise.all(
      keys.map((key) => admin.rpc("rate_limit_hit", { p_key: key, p_window_seconds: limit.windowSeconds, p_max: limit.max })),
    );
    return results.every((r) => r.error || r.data !== false); // error (e.g. not set up yet) → allow
  } catch {
    return true;
  }
}

export function tooMany(limit: Limit, message = "Too many attempts. Please wait a few minutes and try again.") {
  return NextResponse.json({ error: message, rateLimited: true }, { status: 429, headers: { "Retry-After": String(Math.min(limit.windowSeconds, 600)) } });
}
