import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { reconcilePayments } from "@/lib/reconcile";

// Payment safety net, called every 15 minutes by GitHub Actions (.github/workflows/payment-check.yml)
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
  return NextResponse.json({ ok: true, ...result, at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = run; // Vercel Cron uses GET
export const POST = run; // GitHub Actions uses POST
