import "server-only";
import type { User } from "@supabase/supabase-js";
import { setTitle, subjectById } from "./catalog";
import { loadCombos } from "./cart";
import { groupTitle } from "./combos";
import { cashfreeMode, getCashfreePayments, getCashfreeRefunds, isCashfreeConfigured } from "./cashfree";
import { activeGateway } from "./gateway";
import { createAdminClient } from "./supabase/server";

type AdminClient = ReturnType<typeof createAdminClient>;

export type PaymentRow = {
  id: string;
  createdAt: number; // unix seconds
  amount: number; // paise
  status: string; // captured | authorized | failed | refunded | created
  refundStatus: string | null; // partial | full
  amountRefunded: number;
  method: string;
  rzpEmail: string;
  rzpContact: string;
  error: string | null;
  orderId: string | null;
  userEmail: string | null;
  userName: string | null;
  item: string | null;
};

export type RefundRow = { id: string; paymentId: string; amount: number; status: string; createdAt: number; userEmail: string | null; item: string | null };

/** Which gateway the admin Payments tab reads, and whether it is real money. */
export function paymentsSource() {
  return { gateway: activeGateway(), live: cashfreeMode === "production", name: "Cashfree" };
}

/** Payments and refunds of THIS website from Cashfree, joined to our orders and customers. */
export async function getPaymentsReport(admin: AdminClient, users: User[]) {
  return getCashfreeReport(admin, users);
}

/**
 * Cashfree has no "list every payment" call, so this reads the latest orders made on THIS website from our database
 * and asks Cashfree for each order's payments (and refunds for paid orders). Other websites never appear.
 */
async function getCashfreeReport(admin: AdminClient, users: User[], maxOrders = 80) {
  if (!isCashfreeConfigured) return { configured: false as const };
  type Row = {
    razorpay_order_id: string | null; checkout_id?: string | null; user_id: string; item_type: string; subject_id: string | null; status: string;
    amount_paise: number; created_at: string; papers: unknown; pack_id?: string | null;
  };
  const cols = "razorpay_order_id,user_id,item_type,subject_id,status,amount_paise,created_at,papers(set_no,subject_id)";
  // Single-item orders (razorpay_order_id) and cart orders (checkout_id). Falls back if the cart columns aren't added yet.
  const recent = (extra: string) =>
    admin.from("orders").select(`${cols}${extra}`).or("razorpay_order_id.not.is.null,checkout_id.not.is.null").order("created_at", { ascending: false }).limit(maxOrders * 8);
  let res = await recent(",checkout_id,pack_id");
  if (res.error && /pack_id/.test(res.error.message)) res = (await recent(",checkout_id")) as typeof res; // migration 0009 not run yet
  if (res.error && /checkout_id/.test(res.error.message))
    res = (await admin.from("orders").select(cols).not("razorpay_order_id", "is", null).order("created_at", { ascending: false }).limit(maxOrders)) as typeof res;
  const { data, error } = res;
  if (error) return { configured: true as const, error: error.message };
  const combos = await loadCombos(admin);
  const describeRow = (o: Row) => {
    if (o.pack_id) return groupTitle(o.pack_id, combos); // a set pack or combo: one name for all its rows
    const pp = o.papers as { set_no: number; subject_id: string } | null;
    const subj = subjectById(o.subject_id ?? pp?.subject_id ?? "");
    if (o.item_type === "subject") return `${subj?.name ?? o.subject_id} — all 30 sets`;
    return subj && pp ? setTitle(subj, pp.set_no) : "Set";
  };
  // One entry per Cashfree order: a cart groups all of its items.
  type Group = { razorpay_order_id: string; user_id: string; status: string; amount_paise: number; created_at: string; items: string[] };
  const groups = new Map<string, Group>();
  for (const o of (data ?? []) as unknown as Row[]) {
    const id = o.razorpay_order_id ?? o.checkout_id;
    if (!id) continue;
    const g = groups.get(id);
    if (g) {
      g.amount_paise += o.amount_paise;
      const label = describeRow(o);
      if (!(o.pack_id && g.items.includes(label))) g.items.push(label);
      if (o.status === "paid") g.status = "paid";
    } else {
      if (groups.size >= maxOrders) continue;
      groups.set(id, { razorpay_order_id: id, user_id: o.user_id, status: o.status, amount_paise: o.amount_paise, created_at: o.created_at, items: [describeRow(o)] });
    }
  }
  const orders = [...groups.values()];
  const { data: profiles } = await admin.from("profiles").select("id,full_name,phone").limit(20000);
  const prof = new Map((profiles ?? []).map((x) => [x.id as string, x]));
  const emailOf = new Map(users.map((u) => [u.id, u.email ?? null]));
  const describe = (o: Group) => (o.items.length === 1 ? o.items[0] : `Cart (${o.items.length} items): ${o.items.join(", ")}`);
  const STATUS: Record<string, string> = { SUCCESS: "captured", FAILED: "failed" };

  const rows: PaymentRow[] = [];
  const refundRows: RefundRow[] = [];
  try {
    for (let i = 0; i < orders.length; i += 6) {
      await Promise.all(
        orders.slice(i, i + 6).map(async (o) => {
          const id = o.razorpay_order_id;
          const pr = prof.get(o.user_id);
          const base = {
            orderId: id,
            userEmail: emailOf.get(o.user_id) ?? null,
            userName: (pr?.full_name as string | null) ?? null,
            rzpEmail: "",
            rzpContact: (pr?.phone as string | null) ?? "",
            item: describe(o),
          };
          const payments = await getCashfreePayments(id).catch(() => []);
          const refunds = o.status === "paid" ? await getCashfreeRefunds(id).catch(() => []) : [];
          const refunded = refunds.filter((r) => r.refund_status === "SUCCESS").reduce((n, r) => n + Math.round(r.refund_amount * 100), 0);
          for (const r of refunds) {
            refundRows.push({
              id: r.refund_id,
              paymentId: String(r.cf_payment_id ?? ""),
              amount: Math.round(r.refund_amount * 100),
              // map to the same words the page already shows
              status: r.refund_status === "SUCCESS" ? "processed" : r.refund_status === "CANCELLED" || r.refund_status === "REJECTED" ? "failed" : "pending",
              createdAt: r.created_at ? Math.floor(new Date(r.created_at).getTime() / 1000) : 0,
              userEmail: base.userEmail,
              item: base.item,
            });
          }
          if (!payments.length) {
            rows.push({ ...base, id, createdAt: Math.floor(new Date(o.created_at).getTime() / 1000), amount: o.amount_paise, status: "created",
              refundStatus: null, amountRefunded: 0, method: "", error: null });
            return;
          }
          for (const pay of payments) {
            const success = pay.payment_status === "SUCCESS";
            rows.push({
              ...base,
              id: String(pay.cf_payment_id),
              createdAt: Math.floor(new Date(pay.payment_time || o.created_at).getTime() / 1000),
              amount: Math.round(pay.payment_amount * 100),
              status: STATUS[pay.payment_status] ?? "created",
              refundStatus: success && refunded > 0 ? (refunded >= o.amount_paise ? "full" : "partial") : null,
              amountRefunded: success ? refunded : 0,
              method: (pay.payment_group || "").replace(/_/g, " "),
              error: pay.payment_status === "FAILED" ? pay.error_details?.error_description || pay.payment_message || null : null,
            });
          }
        }),
      );
    }
  } catch (e) {
    return { configured: true as const, error: e instanceof Error ? e.message : "Could not reach Cashfree" };
  }
  rows.sort((a, b) => b.createdAt - a.createdAt);
  refundRows.sort((a, b) => b.createdAt - a.createdAt);
  return { configured: true as const, payments: rows, refunds: refundRows };
}
