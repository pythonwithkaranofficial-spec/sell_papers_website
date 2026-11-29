import { NextResponse } from "next/server";
import { getCashfreeOrder, getCashfreePayments } from "@/lib/cashfree";
import { LIMITS, allow, tooMany } from "@/lib/ratelimit";
import { fulfilOrder, isGatewayOrderId, markGatewayOrderFailed, ordersForGatewayId } from "@/lib/orders";
import { createAdminClient, getUser } from "@/lib/supabase/server";

// Called by the browser after the Cashfree window closes. Access is granted only after Cashfree's servers
// confirm the order is PAID (the browser's word is never trusted).
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!(await allow(LIMITS.verify, user.id))) return tooMany(LIMITS.verify);
  const b = (await req.json().catch(() => ({}))) as {
    gateway?: string;
    orderId?: string;
  };
  const admin = createAdminClient();
  const ownOrder = async (gatewayOrderId: string) => {
    // A single item, or every item of a cart checkout — all must belong to the signed-in buyer.
    const rows = await ordersForGatewayId(admin, gatewayOrderId);
    return rows.length && rows.every((o) => o.user_id === user.id) ? rows : null;
  };

  if (b.gateway === "cashfree") {
    if (!isGatewayOrderId(b.orderId)) return NextResponse.json({ error: "Missing order." }, { status: 400 });
    if (!(await ownOrder(b.orderId))) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    try {
      const order = await getCashfreeOrder(b.orderId);
      if (order.order_status !== "PAID") {
        const payments = await getCashfreePayments(b.orderId).catch(() => []);
        const last = payments[0];
        if (last?.payment_status === "FAILED") await markGatewayOrderFailed(admin, b.orderId);
        return NextResponse.json(
          { ok: false, status: last?.payment_status ?? order.order_status, error: last?.payment_status === "FAILED" ? "Payment failed. No money was taken — please try again." : "Payment not completed." },
          { status: 402 },
        );
      }
      const payments = await getCashfreePayments(b.orderId);
      const paid = payments.find((p) => p.payment_status === "SUCCESS");
      const res = await fulfilOrder(b.orderId, String(paid?.cf_payment_id ?? ""));
      if (!res.ok) return NextResponse.json({ error: res.reason }, { status: 500 });
      return NextResponse.json({ ok: true });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Could not check the payment." }, { status: 502 });
    }
  }

  return NextResponse.json({ error: "Unknown payment method." }, { status: 400 });
}
