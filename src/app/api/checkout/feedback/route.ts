import { NextResponse } from "next/server";
import { isGatewayOrderId, ordersForGatewayId } from "@/lib/orders";
import { LIMITS, allow, tooMany } from "@/lib/ratelimit";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createAdminClient, getUser } from "@/lib/supabase/server";

const REASONS = ["payment_failed", "see_sample", "price", "later", "help", "other"] as const;

// POST { orderId, reason, note? } → records why a buyer left the payment window (optional; never blocks anything).
export async function POST(req: Request) {
  if (!isSupabaseConfigured) return NextResponse.json({ ok: false }, { status: 503 });
  const user = await getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  if (!(await allow(LIMITS.feedback, user.id))) return tooMany(LIMITS.feedback);

  const body = (await req.json().catch(() => ({}))) as { orderId?: string; reason?: string; note?: string };
  if (!isGatewayOrderId(body.orderId) || !REASONS.includes(body.reason as (typeof REASONS)[number]))
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });

  const admin = createAdminClient();
  // Only about the buyer's own, still-unpaid order.
  const orders = await ordersForGatewayId(admin, body.orderId);
  if (!orders.length || orders.some((o) => o.user_id !== user.id))
    return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });

  const { error } = await admin.from("checkout_feedback").insert({
    user_id: user.id,
    gateway_order_id: body.orderId,
    reason: body.reason,
    note: body.note ? String(body.note).slice(0, 300) : null,
  });
  // Table not created yet (migration 0007) or any other problem: answer politely, the buyer is never affected.
  if (error) return NextResponse.json({ ok: false }, { status: 200 });
  return NextResponse.json({ ok: true });
}
