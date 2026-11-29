import { NextResponse } from "next/server";
import { priceCart } from "@/lib/cart";
import { cleanCart } from "@/lib/cart-shared";
import { LIMITS, allow, ipKey, tooMany } from "@/lib/ratelimit";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createAdminClient, getUser } from "@/lib/supabase/server";

// POST { items, coupon? } → live prices for the cart page (what is buyable, owned or unavailable, coupon, total).
// Display only: /api/cart/checkout prices everything again before taking payment.
export async function POST(req: Request) {
  if (!isSupabaseConfigured) return NextResponse.json({ error: "The shop is not set up yet." }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { items?: unknown; coupon?: string };
  const user = await getUser();
  const limit = body.coupon ? LIMITS.quoteCoupon : LIMITS.quote;
  if (!(await allow(limit, ipKey(req), user?.id))) return tooMany(limit);
  try {
    const { quote } = await priceCart(createAdminClient(), cleanCart(body.items), user?.id ?? null, body.coupon || null);
    return NextResponse.json(quote, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not load your cart." }, { status: 500 });
  }
}
