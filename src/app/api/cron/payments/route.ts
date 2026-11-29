import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { reconcilePayments } from "@/lib/reconcile";
import { sendCheckoutReminders } from "@/lib/unfinished";

// Payment safety net + unfinished-checkout reminders, called every 15 minutes by GitHub Actions (.github/workflows/payment-check.yml)
// and once a day by Vercel Cron (vercel.json). Both send "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 60;

function authorised(req: Request) {
  const secret = process.env.CRON_SECRET || "";
  if (secret.length < 24) return false; // not configured → refuse everyone
  const given = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

async function run(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await reconcilePayments();
  // Then: one reminder email for checkouts left unfinished ~2 hours ago (after paid ones were unlocked above).
  const reminders = await sendCheckoutReminders().catch((e: unknown) => ({ error: e instanceof Error ? e.message : "failed" }));
  return NextResponse.json({ ok: true, ...result, reminders, at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = run; // Vercel Cron uses GET
export const POST = run; // GitHub Actions uses POST
