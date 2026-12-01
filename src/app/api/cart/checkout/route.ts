import { NextResponse } from "next/server";
import { priceCart } from "@/lib/cart";
import { cleanCart } from "@/lib/cart-shared";
import { cashfreeCustomerId, cashfreeMode, createCashfreeOrder, normalisePhone } from "@/lib/cashfree";
import { activeGateway } from "@/lib/gateway";
import { LIMITS, allow, ipKey, tooMany } from "@/lib/ratelimit";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createAdminClient, getUser } from "@/lib/supabase/server";

// Pays for the whole cart in ONE Cashfree payment. Every item gets its own order row (status "created"),
// all sharing checkout_id = the Cashfree order id; access is granted only after Cashfree confirms the payment.
export async function POST(req: Request) {
  if (!isSupabaseConfigured || !activeGateway())
    return NextResponse.json({ error: "Payments are not set up yet. Please try again soon." }, { status: 503 });
  if (activeGateway() !== "cashfree")
    return NextResponse.json({ error: "Cart checkout is not available right now. Please buy items one at a time." }, { status: 503 });
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in to check out." }, { status: 401 });
  if (!(await allow(LIMITS.checkout, user.id, ipKey(req)))) return tooMany(LIMITS.checkout);

  const body = (await req.json().catch(() => ({}))) as { items?: unknown; coupon?: string; phone?: string };
  const items = cleanCart(body.items);
  if (!items.length) return NextResponse.json({ error: "Your cart is empty." }, { status: 400 });

  const admin = createAdminClient();
  const [priced, profileRes] = await Promise.all([
    priceCart(admin, items, user.id, body.coupon || null).catch((e: unknown) => (e instanceof Error ? e : new Error("Could not load your cart."))),
    admin.from("profiles").select("phone,full_name").eq("id", user.id).maybeSingle(),
  ]);
  if (priced instanceof Error) return NextResponse.json({ error: priced.message }, { status: 500 });
  const { quote, couponId, expand } = priced;

  // Prices or ownership changed since the cart page loaded: send the fresh cart back instead of charging.
  if (quote.lines.some((l) => l.status !== "ok"))
    return NextResponse.json({ stale: true, quote, error: "Your cart was updated — please check it and pay again." }, { status: 409 });
  if (body.coupon && quote.couponError) return NextResponse.json({ couponError: true, error: quote.couponError, quote }, { status: 400 });
  if (quote.totalPaise < 100) return NextResponse.json({ error: "Nothing to pay for." }, { status: 400 });

  const profile = profileRes.data as { phone: string | null; full_name: string | null } | null;
  const phone = normalisePhone(body.phone) ?? normalisePhone(profile?.phone);
  if (!phone)
    return NextResponse.json(
      { needPhone: true, error: body.phone ? "Please enter a valid 10-digit Indian mobile number." : "Mobile number needed for payment." },
      { status: 400 },
    );

  const checkoutId = crypto.randomUUID();
  // Each line becomes one order row per thing it unlocks (a set, or a subject bundle). Packs and combos are split
  // over their parts so the parts add up exactly to the line's totals; pack_id remembers where they came from.
  const split = (total: number, n: number, i: number) => Math.floor(total / n) + (i < total % n ? 1 : 0);
  type OrderInsert = {
    user_id: string; currency: string; checkout_id: string; razorpay_order_id: null; coupon_id: string | null; coupon_code: string | null;
    item_type: string; paper_id: string | null; subject_id: string | null; amount_paise: number; discount_paise: number;
    list_amount_paise: number | null; pack_id?: string | null;
  };
  const rows = quote.lines.flatMap((l): OrderInsert[] => {
    const ex = expand.get(l.key) ?? {};
    const parts: { paper?: string; subject?: string }[] = [
      ...(ex.papers ?? []).map((paper) => ({ paper })),
      ...(ex.subjects ?? []).map((subject) => ({ subject })),
    ];
    return parts.map((part, i) => ({
      user_id: user.id,
      currency: "INR",
      checkout_id: checkoutId,
      razorpay_order_id: null,
      coupon_id: l.discountPaise > 0 ? couponId : null,
      coupon_code: l.discountPaise > 0 ? quote.coupon?.code ?? null : null,
      item_type: part.paper ? "paper" : "subject",
      paper_id: part.paper ?? null,
      subject_id: part.subject ?? null,
      amount_paise: split(l.finalPaise, parts.length, i),
      discount_paise: split(l.discountPaise, parts.length, i),
      list_amount_paise: l.discountPaise > 0 ? split(l.pricePaise, parts.length, i) : null,
      pack_id: ex.group ?? null,
    }));
  });
  if (rows.reduce((n, r) => n + r.amount_paise, 0) !== quote.totalPaise)
    return NextResponse.json({ error: "Could not start checkout. Please try again." }, { status: 500 });
  const count = quote.lines.length;
  const note = `${count} item${count === 1 ? "" : "s"}: ${quote.lines.map((l) => l.title).join(", ")}`.slice(0, 190);

  const [insertRes, cf] = await Promise.all([
    // pack_id needs migration 0009; without it the order is saved without the pack name (nothing else changes).
    admin.from("orders").insert(rows).then(async (r) =>
      r.error && /pack_id/.test(r.error.message) ? admin.from("orders").insert(rows.map((row) => { const r = { ...row }; delete r.pack_id; return r; })) : r,
    ),
    createCashfreeOrder({
      orderId: checkoutId,
      amountPaise: quote.totalPaise,
      customerId: cashfreeCustomerId(user.id),
      phone,
      email: user.email,
      name: profile?.full_name ?? null,
      note: quote.coupon ? `${note} (coupon ${quote.coupon.code})`.slice(0, 200) : note,
    }).then(
      (order) => ({ order, error: null as string | null }),
      (e: unknown) => ({ order: null, error: e instanceof Error ? e.message : "Could not start payment." }),
    ),
    phone !== profile?.phone ? admin.from("profiles").upsert({ id: user.id, phone }, { onConflict: "id" }) : Promise.resolve(null),
  ]);
  if (insertRes.error) {
    const setup = /checkout_id/.test(insertRes.error.message);
    return NextResponse.json(
      { error: setup ? "Cart checkout needs a one-time database update. Please buy items one at a time for now." : "Could not start checkout." },
      { status: 500 },
    );
  }
  if (!cf.order) {
    await admin.from("orders").update({ status: "failed" }).eq("checkout_id", checkoutId);
    return NextResponse.json({ error: `Could not start payment: ${cf.error}` }, { status: 502 });
  }
  return NextResponse.json({
    gateway: "cashfree",
    mode: cashfreeMode,
    orderId: checkoutId,
    amount: quote.totalPaise,
    paymentSessionId: cf.order.payment_session_id,
  });
}
