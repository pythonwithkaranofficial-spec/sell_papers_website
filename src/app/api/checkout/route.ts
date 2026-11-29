import { NextResponse } from "next/server";
import { setTitle, subjectById } from "@/lib/catalog";
import { cashfreeCustomerId, cashfreeMode, createCashfreeOrder, normalisePhone } from "@/lib/cashfree";
import { applyCoupon } from "@/lib/coupons";
import { activeGateway } from "@/lib/gateway";
import { razorpay, razorpayKeyId } from "@/lib/razorpay";
import { site } from "@/lib/site";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createAdminClient, getUser } from "@/lib/supabase/server";

// Warm-up: the Buy button pings this when it appears, so the server is ready before the click (no cold start).
export function GET() {
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

// Creates an order for one set or a whole-subject bundle with the active payment gateway (Cashfree or Razorpay).
// The price always comes from the database, never from the browser.
export async function POST(req: Request) {
  const gateway = activeGateway();
  if (!isSupabaseConfigured || !gateway)
    return NextResponse.json({ error: "Payments are not set up yet. Please try again soon." }, { status: 503 });
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in to buy." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { type?: string; paperId?: string; subjectId?: string; phone?: string; coupon?: string };
  const admin = createAdminClient();
  let amount = 0;
  let description = "";
  const row: Record<string, unknown> = { user_id: user.id };

  // Look up the item, what the buyer already owns, and their profile at the same time (one round trip instead of three).
  const isPaper = body.type === "paper" && !!body.paperId;
  const isSubject = body.type === "subject" && !!body.subjectId;
  if (!isPaper && !isSubject) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const [itemRes, ownedRes, profileRes] = await Promise.all([
    isPaper
      ? admin.from("papers").select("id,subject_id,set_no,price_paise,is_published,paper_files(kind)").eq("id", body.paperId!).maybeSingle()
      : admin.from("subjects").select("id,name,class_level,bundle_price_paise,is_bundle_on_sale").eq("id", body.subjectId!).maybeSingle(),
    admin.from("purchases").select("paper_id,subject_id").eq("user_id", user.id),
    gateway === "cashfree" ? admin.from("profiles").select("phone,full_name").eq("id", user.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const owned = ownedRes.data ?? [];
  let itemSubjectId = "";

  if (isPaper) {
    const paper = itemRes.data as { id: string; subject_id: string; set_no: number; price_paise: number; is_published: boolean; paper_files: unknown[] } | null;
    if (!paper || !paper.is_published || !paper.paper_files?.length)
      return NextResponse.json({ error: "This set is not available yet." }, { status: 404 });
    if (owned.some((o) => o.paper_id === paper.id || o.subject_id === paper.subject_id))
      return NextResponse.json({ error: "You already own this set." }, { status: 409 });
    amount = paper.price_paise;
    itemSubjectId = paper.subject_id;
    const subject = subjectById(paper.subject_id);
    description = subject ? setTitle(subject, paper.set_no) : `Set ${paper.set_no}`;
    Object.assign(row, { item_type: "paper", paper_id: paper.id });
  } else {
    const subj = itemRes.data as { id: string; name: string; class_level: string; bundle_price_paise: number; is_bundle_on_sale: boolean } | null;
    if (!subj || !subj.is_bundle_on_sale) return NextResponse.json({ error: "Bundle not available." }, { status: 404 });
    if (owned.some((o) => o.subject_id === subj.id)) return NextResponse.json({ error: "You already own this bundle." }, { status: 409 });
    amount = subj.bundle_price_paise;
    itemSubjectId = subj.id;
    description = `Class ${subj.class_level} ${subjectById(subj.id)?.name ?? subj.name} — all sets`;
    Object.assign(row, { item_type: "subject", subject_id: subj.id });
  }

  // Coupon: checked again here (never trusted from the browser) and applied to the price charged.
  if (body.coupon) {
    const c = await applyCoupon(admin, body.coupon, user.id, {
      kind: isPaper ? "paper" : "subject",
      subjectId: itemSubjectId,
      classLevel: subjectById(itemSubjectId)?.classLevel ?? "",
      basePaise: amount,
    });
    if (!c.ok) return NextResponse.json({ couponError: true, error: c.error }, { status: 400 });
    Object.assign(row, { coupon_id: c.coupon.id, coupon_code: c.coupon.code, discount_paise: c.discount, list_amount_paise: amount });
    description = `${description} (coupon ${c.coupon.code})`;
    amount = c.finalPaise;
  }

  if (gateway === "cashfree") {
    // Cashfree needs the buyer's mobile number. Ask once, then remember it on the profile.
    const profile = profileRes.data as { phone: string | null; full_name: string | null } | null;
    const phone = normalisePhone(body.phone) ?? normalisePhone(profile?.phone);
    if (!phone)
      return NextResponse.json(
        { needPhone: true, error: body.phone ? "Please enter a valid 10-digit Indian mobile number." : "Mobile number needed for payment." },
        { status: 400 },
      );
    // Our order id is created here, so saving the order and asking Cashfree can happen at the same time.
    const orderId = crypto.randomUUID();
    const [insertRes, cf] = await Promise.all([
      admin.from("orders").insert({ ...row, id: orderId, razorpay_order_id: orderId, amount_paise: amount, currency: "INR" }),
      createCashfreeOrder({
        orderId,
        amountPaise: amount,
        customerId: cashfreeCustomerId(user.id),
        phone,
        email: user.email,
        name: profile?.full_name ?? null,
        note: description,
      }).then(
        (order) => ({ order, error: null as string | null }),
        (e: unknown) => ({ order: null, error: e instanceof Error ? e.message : "Could not start payment." }),
      ),
      phone !== profile?.phone ? admin.from("profiles").upsert({ id: user.id, phone }, { onConflict: "id" }) : Promise.resolve(null),
    ]);
    if (insertRes.error) return NextResponse.json({ error: "Could not start checkout." }, { status: 500 });
    if (!cf.order) {
      await admin.from("orders").update({ status: "failed" }).eq("id", orderId);
      return NextResponse.json({ error: `Could not start payment: ${cf.error}` }, { status: 502 });
    }
    return NextResponse.json({ gateway: "cashfree", mode: cashfreeMode, orderId, amount, paymentSessionId: cf.order.payment_session_id });
  }

  const { data: dbOrder, error } = await admin.from("orders").insert({ ...row, amount_paise: amount, currency: "INR" }).select("id").single();
  if (error || !dbOrder) return NextResponse.json({ error: "Could not start checkout." }, { status: 500 });

  const rzOrder = await razorpay().orders.create({
    amount,
    currency: "INR",
    receipt: dbOrder.id.slice(0, 40),
    notes: { order_db_id: dbOrder.id, user_id: user.id },
  });
  await admin.from("orders").update({ razorpay_order_id: rzOrder.id }).eq("id", dbOrder.id);

  return NextResponse.json({
    gateway: "razorpay",
    keyId: razorpayKeyId,
    orderId: rzOrder.id,
    amount,
    currency: "INR",
    name: site.name,
    description,
    email: user.email ?? "",
  });
}
