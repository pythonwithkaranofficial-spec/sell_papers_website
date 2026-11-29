import { NextResponse } from "next/server";
import { lookupCoupon } from "@/lib/coupons";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createAdminClient, getUser } from "@/lib/supabase/server";

// POST { code } → is this coupon valid right now, and what does it give? (Checkout re-checks everything.)
export async function POST(req: Request) {
  if (!isSupabaseConfigured) return NextResponse.json({ ok: false, error: "Coupons are not available yet." }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { code?: string };
  const user = await getUser(); // when signed in, also check "once per account" straight away
  const res = await lookupCoupon(createAdminClient(), body.code, user?.id ?? null);
  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
