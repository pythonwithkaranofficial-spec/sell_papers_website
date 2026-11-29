import "server-only";
import { getCashfreeOrder, getCashfreePayments, isCashfreeConfigured } from "./cashfree";
import { activeGateway } from "./gateway";
import { fulfilOrder, markGatewayOrderFailed } from "./orders";
import { createAdminClient } from "./supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN = 60_000;
const HOUR = 60 * MIN;

export type ReconcileResult = { checked: number; unlocked: number; failed: number; pending: number; errors: number; skipped?: string };

type Row = { id: string; status: string; created_at: string; razorpay_order_id: string | null; checkout_id?: string | null };

/**
 * Safety net for payments: asks Cashfree about orders that are still unpaid here.
 *  • Cashfree says PAID      → unlock the papers (same code as the webhook; safe to repeat)
 *  • expired / last try failed / over a day old without payment → mark failed
 *  • otherwise               → leave it (the buyer may still be paying)
 * Covers the rare case where Cashfree's webhook never reaches the site and the buyer closed the page.
 */
export async function reconcilePayments(opts: { userId?: string; minAgeMinutes?: number; limit?: number } = {}): Promise<ReconcileResult> {
  const result: ReconcileResult = { checked: 0, unlocked: 0, failed: 0, pending: 0, errors: 0 };
  if (activeGateway() !== "cashfree" || !isCashfreeConfigured) return { ...result, skipped: "Cashfree is not the active gateway" };

  const admin = createAdminClient();
  const now = Date.now();
  const before = new Date(now - (opts.minAgeMinutes ?? 10) * MIN).toISOString();
  const createdSince = new Date(now - 3 * 24 * HOUR).toISOString(); // unpaid orders are checked for 3 days
  const failedSince = new Date(now - 6 * HOUR).toISOString(); // "failed" ones for 6 hours (a buyer may retry and pay)

  const load = async (cols: string) => {
    let q = admin
      .from("orders")
      .select(cols)
      .lte("created_at", before)
      .or(`and(status.eq.created,created_at.gte.${createdSince}),and(status.eq.failed,created_at.gte.${failedSince})`)
      .order("created_at", { ascending: true })
      .limit(500);
    if (opts.userId) q = q.eq("user_id", opts.userId);
    return q;
  };
  let res = await load("id,status,created_at,razorpay_order_id,checkout_id");
  if (res.error && /checkout_id/.test(res.error.message)) res = await load("id,status,created_at,razorpay_order_id");
  if (res.error) return { ...result, errors: 1, skipped: res.error.message };

  // One Cashfree order per single item (razorpay_order_id) or per cart (checkout_id). Our Cashfree ids are UUIDs.
  const groups = new Map<string, { created: number }>();
  for (const o of (res.data ?? []) as unknown as Row[]) {
    const gid = o.razorpay_order_id ?? o.checkout_id ?? null;
    if (!gid || !UUID.test(gid)) continue;
    const g = groups.get(gid) ?? { created: Number.POSITIVE_INFINITY };
    g.created = Math.min(g.created, new Date(o.created_at).getTime());
    groups.set(gid, g);
  }
  const todo = [...groups.entries()].slice(0, opts.limit ?? 40);

  for (let i = 0; i < todo.length; i += 5) {
    await Promise.all(
      todo.slice(i, i + 5).map(async ([gid, g]) => {
        result.checked++;
        try {
          const order = await getCashfreeOrder(gid);
          if (order.order_status === "PAID") {
            const payments = await getCashfreePayments(gid).catch(() => []);
            const paid = payments.find((p) => p.payment_status === "SUCCESS");
            const done = await fulfilOrder(gid, String(paid?.cf_payment_id ?? ""));
            if (done.ok) result.unlocked++;
            else result.errors++;
            return;
          }
          if (order.order_status === "EXPIRED" || order.order_status === "TERMINATED") {
            await markGatewayOrderFailed(admin, gid);
            result.failed++;
            return;
          }
          const payments = await getCashfreePayments(gid).catch(() => []);
          const last = payments[0];
          if (last?.payment_status === "FAILED" || now - g.created > 24 * HOUR) {
            await markGatewayOrderFailed(admin, gid);
            result.failed++;
          } else result.pending++;
        } catch {
          result.errors++; // e.g. an order Cashfree doesn't know (a different key/mode) — try again next run
        }
      }),
    );
  }
  return result;
}
