import "server-only";
import { after } from "next/server";
import { sendOrderConfirmation } from "./email";
import { createAdminClient } from "./supabase/server";

type AdminClient = ReturnType<typeof createAdminClient>;

export type OrderRow = {
  id: string;
  user_id: string;
  item_type: "paper" | "subject";
  paper_id: string | null;
  subject_id: string | null;
  status: string;
  amount_paise: number;
};

/** Gateway order ids are our UUIDs (Cashfree; older Razorpay orders used "order_…"). Anything else is rejected before it reaches a query. */
export const isGatewayOrderId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(id);

/**
 * Every order row paid by one gateway order: a single item (orders.razorpay_order_id) or all items of a
 * cart checkout (orders.checkout_id).
 */
export async function ordersForGatewayId(admin: AdminClient, gatewayOrderId: string): Promise<OrderRow[]> {
  if (!isGatewayOrderId(gatewayOrderId)) return [];
  const cols = "id,user_id,item_type,paper_id,subject_id,status,amount_paise";
  const { data: single } = await admin.from("orders").select(cols).eq("razorpay_order_id", gatewayOrderId).maybeSingle();
  if (single) return [single as OrderRow];
  const { data: cart, error } = await admin.from("orders").select(cols).eq("checkout_id", gatewayOrderId);
  if (error) return []; // checkout_id column not added yet (migration 0004)
  return (cart ?? []) as OrderRow[];
}

/** Marks unpaid orders of a gateway order as failed (never downgrades a paid one). */
export async function markGatewayOrderFailed(admin: AdminClient, gatewayOrderId: string) {
  const ids = (await ordersForGatewayId(admin, gatewayOrderId)).filter((o) => o.status === "created").map((o) => o.id);
  if (ids.length) await admin.from("orders").update({ status: "failed" }).in("id", ids).eq("status", "created");
}

/**
 * Marks an order (or every item of a cart checkout) paid and grants access. Idempotent: safe to call from both
 * the checkout verification route and the payment webhooks.
 */
export async function fulfilOrder(gatewayOrderId: string, paymentId: string) {
  const admin = createAdminClient();
  const orders = await ordersForGatewayId(admin, gatewayOrderId);
  if (!orders.length) return { ok: false as const, reason: "order not found" };

  const unpaid = orders.filter((o) => o.status !== "paid").map((o) => o.id);
  let newlyPaid: string[] = [];
  if (unpaid.length) {
    // Only rows that are still unpaid get updated, so if the page, the webhook and the checker confirm the same
    // payment at the same moment, exactly one of them "wins" — and only that one sends the confirmation email.
    const { data: changed } = await admin
      .from("orders")
      .update({ status: "paid", razorpay_payment_id: paymentId, paid_at: new Date().toISOString() })
      .in("id", unpaid)
      .neq("status", "paid")
      .select("id");
    newlyPaid = (changed ?? []).map((r) => r.id as string);
  }
  for (const order of orders) {
    const grant = {
      user_id: order.user_id,
      order_id: order.id,
      subject_id: order.item_type === "subject" ? order.subject_id : null,
      paper_id: order.item_type === "subject" ? null : order.paper_id,
    };
    const { error } = await admin.from("purchases").insert(grant);
    if (error && error.code !== "23505") return { ok: false as const, reason: error.message }; // 23505 = already granted
  }
  if (newlyPaid.length) {
    const send = () => sendOrderConfirmation(newlyPaid, gatewayOrderId, paymentId).catch(() => {});
    try {
      after(send); // after the response, so the buyer isn't kept waiting
    } catch {
      await send(); // outside a request (e.g. a script)
    }
  }
  return { ok: true as const, order: orders[0], orders };
}
