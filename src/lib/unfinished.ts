import "server-only";
import { setTitle, subjectById } from "./catalog";
import { groupTitle } from "./combos";
import { isEmailConfigured, sendEmail } from "./email";
import { parsePackId } from "./packs";
import { SETS_PER_SUBJECT, formatINR, site } from "./site";
import { createAdminClient } from "./supabase/server";

type AdminClient = ReturnType<typeof createAdminClient>;

/** Reminders are only sent for checkouts started after this feature went live (no surprise emails about old attempts). */
export const REMINDERS_START = "2026-11-29T14:05:30Z"; // just after the last attempt made before this feature existed
const REMIND_AFTER_MS = 2 * 60 * 60 * 1000; // wait 2 hours: many buyers come back on their own
const REMIND_WITHIN_MS = 3 * 24 * 60 * 60 * 1000; // never remind about attempts older than 3 days
const ONE_REMINDER_PER_MS = 7 * 24 * 60 * 60 * 1000; // at most one reminder email per person per week

export type UnfinishedItem = { kind: "paper" | "subject" | "pack" | "combo"; id: string; subjectId: string; label: string; href: string; owned: boolean };
export type UnfinishedCheckout = {
  gid: string;
  userId: string;
  orderIds: string[];
  createdAt: string;
  status: "created" | "failed";
  amountPaise: number;
  items: UnfinishedItem[];
  /** every item in it is owned now (they paid later, maybe in another order) */
  paidLater: boolean;
  reminderSentAt: string | null;
  /** buyer's answer to "what happened?" after leaving the payment window (null if not answered) */
  reason: string | null;
};

type Row = {
  id: string;
  user_id: string;
  status: "created" | "failed";
  item_type: "paper" | "subject";
  paper_id: string | null;
  subject_id: string | null;
  amount_paise: number;
  created_at: string;
  razorpay_order_id: string | null;
  checkout_id?: string | null;
  reminder_sent_at?: string | null;
  pack_id?: string | null;
  papers: { set_no: number; subject_id: string } | null;
};

/** Recent checkouts that were started but never paid, newest first, grouped per payment attempt (a cart is one). */
export async function loadUnfinished(admin: AdminClient, opts: { sinceDays?: number; userIds?: string[] } = {}) {
  const since = new Date(Date.now() - (opts.sinceDays ?? 30) * 24 * 60 * 60 * 1000).toISOString();
  const cols = "id,user_id,status,item_type,paper_id,subject_id,amount_paise,created_at,razorpay_order_id,papers(set_no,subject_id)";
  const run = (extra: string) => {
    let q = admin.from("orders").select(cols + extra).in("status", ["created", "failed"]).gte("created_at", since).order("created_at", { ascending: false }).limit(2000);
    if (opts.userIds) q = q.in("user_id", opts.userIds);
    return q;
  };
  let res = await run(",checkout_id,reminder_sent_at,pack_id");
  if (res.error && /pack_id/.test(res.error.message)) res = await run(",checkout_id,reminder_sent_at"); // migration 0009 not run yet
  const columnsReady = !res.error;
  if (res.error) res = await run(",checkout_id"); // migration 0006 not run yet
  if (res.error) return { columnsReady: false, checkouts: [] as UnfinishedCheckout[], error: res.error.message };
  const rows = (res.data ?? []) as unknown as Row[];

  const userIds = [...new Set(rows.map((r) => r.user_id))];
  const { data: owned } = userIds.length
    ? await admin.from("purchases").select("user_id,paper_id,subject_id").in("user_id", userIds)
    : { data: [] as { user_id: string; paper_id: string | null; subject_id: string | null }[] };
  const ownsSubject = new Set((owned ?? []).filter((p) => p.subject_id).map((p) => `${p.user_id}|${p.subject_id}`));
  const ownsPaper = new Set((owned ?? []).filter((p) => p.paper_id).map((p) => `${p.user_id}|${p.paper_id}`));

  const groups = new Map<string, UnfinishedCheckout>();
  for (const r of rows) {
    const gid = r.razorpay_order_id ?? r.checkout_id ?? r.id;
    const subjectId = r.subject_id ?? r.papers?.subject_id ?? "";
    const subject = subjectById(subjectId);
    const href = subject ? `/classes/${subject.classLevel}/${subject.slug}` : "/papers";
    const item: UnfinishedItem =
      r.item_type === "subject"
        ? {
            kind: "subject",
            id: subjectId,
            subjectId,
            label: `Class ${subject?.classLevel ?? ""} ${subject?.name ?? "Subject"} — all ${SETS_PER_SUBJECT} sets`,
            href,
            owned: ownsSubject.has(`${r.user_id}|${subjectId}`),
          }
        : {
            kind: "paper",
            id: r.paper_id ?? "",
            subjectId,
            label: subject && r.papers ? `Class ${subject.classLevel} ${setTitle(subject, r.papers.set_no)}` : "Practice set",
            href,
            owned: ownsPaper.has(`${r.user_id}|${r.paper_id}`) || ownsSubject.has(`${r.user_id}|${subjectId}`),
          };
    // Rows of one set pack or combo show as a single item (owned only if every part is owned).
    if (r.pack_id) {
      const pk = parsePackId(r.pack_id);
      const grouped: UnfinishedItem = {
        kind: pk ? "pack" : "combo",
        id: r.pack_id,
        subjectId: pk?.subjectId ?? "",
        label: groupTitle(r.pack_id),
        href: pk ? href : `/classes/${r.pack_id.split("-")[1] ?? ""}`,
        owned: item.owned,
      };
      const g0 = groups.get(gid);
      const existing = g0?.items.find((i) => i.id === r.pack_id);
      if (existing) {
        existing.owned = existing.owned && item.owned;
        g0!.orderIds.push(r.id);
        g0!.amountPaise += r.amount_paise;
        continue;
      }
      Object.assign(item, grouped);
    }
    const g = groups.get(gid);
    if (g) {
      g.orderIds.push(r.id);
      g.items.push(item);
      g.amountPaise += r.amount_paise;
      if (r.created_at < g.createdAt) g.createdAt = r.created_at;
      if (r.reminder_sent_at && !g.reminderSentAt) g.reminderSentAt = r.reminder_sent_at;
    } else {
      groups.set(gid, {
        gid,
        userId: r.user_id,
        orderIds: [r.id],
        createdAt: r.created_at,
        status: r.status,
        amountPaise: r.amount_paise,
        items: [item],
        paidLater: false,
        reminderSentAt: r.reminder_sent_at ?? null,
        reason: null,
      });
    }
  }
  // Latest "what happened?" answer per checkout (table from migration 0007; skipped if it isn't there yet)
  const gids = [...groups.keys()];
  if (gids.length) {
    const fb = await admin.from("checkout_feedback").select("gateway_order_id,reason,created_at").in("gateway_order_id", gids).order("created_at");
    if (!fb.error) for (const f of fb.data ?? []) { const g = groups.get(f.gateway_order_id as string); if (g) g.reason = f.reason as string; }
  }
  const checkouts = [...groups.values()].map((g) => ({ ...g, paidLater: g.items.every((i) => i.owned) }));
  checkouts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { columnsReady, checkouts, error: null as string | null };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * "Your order wasn't completed" emails: one per person, about two hours after an unfinished checkout, only for items
 * they still don't own. Called by the payment checker (every 15 minutes, and daily). Safe to run at the same time
 * from two places: each order is claimed before its email is sent.
 */
export async function sendCheckoutReminders(opts: { max?: number } = {}) {
  const result = { candidates: 0, sent: 0, skipped: 0, failed: 0 };
  if (!isEmailConfigured) return { ...result, note: "email not configured" };
  const admin = createAdminClient();
  const { columnsReady, checkouts } = await loadUnfinished(admin, { sinceDays: 3 });
  if (!columnsReady) return { ...result, note: "run migration 0006 first" };

  const now = Date.now();
  const due = checkouts.filter((c) => {
    const age = now - new Date(c.createdAt).getTime();
    return !c.reminderSentAt && !c.paidLater && c.createdAt >= REMINDERS_START && age >= REMIND_AFTER_MS && age <= REMIND_WITHIN_MS;
  });
  const byUser = new Map<string, UnfinishedCheckout[]>();
  for (const c of due) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c]);
  result.candidates = byUser.size;

  for (const [userId, list] of [...byUser.entries()].slice(0, opts.max ?? 30)) {
    // Still shopping right now (another checkout in the last 2 hours)? Wait for a later run.
    const recent = checkouts.some((c) => c.userId === userId && now - new Date(c.createdAt).getTime() < REMIND_AFTER_MS);
    const { count: recentReminders } = await admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("reminder_sent_at", new Date(now - ONE_REMINDER_PER_MS).toISOString());
    const orderIds = list.flatMap((c) => c.orderIds);
    if (recent || (recentReminders ?? 0) > 0) {
      if ((recentReminders ?? 0) > 0) await admin.from("orders").update({ reminder_sent_at: new Date().toISOString() }).in("id", orderIds).is("reminder_sent_at", null);
      result.skipped++;
      continue;
    }

    // Items still not owned, without duplicates; a set is dropped when its whole bundle is also listed.
    const seen = new Set<string>();
    const items = list
      .flatMap((c) => c.items)
      .filter((i) => !i.owned && i.id && !seen.has(`${i.kind}:${i.id}`) && seen.add(`${i.kind}:${i.id}`));
    const bundles = new Set(items.filter((i) => i.kind === "subject").map((i) => i.subjectId));
    const final = items.filter((i) => i.kind === "subject" || !bundles.has(i.subjectId));
    if (!final.length) {
      result.skipped++;
      continue;
    }

    // Claim these orders first, so two runs at the same moment can't both email.
    const { data: claimed } = await admin
      .from("orders")
      .update({ reminder_sent_at: new Date().toISOString() })
      .in("id", orderIds)
      .is("reminder_sent_at", null)
      .select("id");
    if (!claimed?.length) {
      result.skipped++;
      continue;
    }

    const [{ data: u }, { data: profile }] = await Promise.all([
      admin.auth.admin.getUserById(userId),
      admin.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
    ]);
    const email = u?.user?.email;
    if (!email) {
      result.skipped++;
      continue;
    }
    const first = ((profile?.full_name as string | null) || "").split(" ")[0];
    const add = final
      .map((i) => (i.kind === "subject" ? `s:${i.id}` : i.kind === "pack" ? `k:${i.id}` : i.kind === "combo" ? `c:${i.id}` : `p:${i.id}:${i.subjectId}`))
      .join(",");
    const cartUrl = `${site.url}/cart?add=${encodeURIComponent(add)}`;
    const total = list.reduce((n, c) => n + c.amountPaise, 0);

    const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fb;padding:24px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden">
    <tr><td style="background:#0b1426;padding:20px 28px;color:#ffffff;font-size:16px;font-weight:bold">${esc(site.name)}</td></tr>
    <tr><td style="padding:28px">
      <h1 style="margin:0 0 12px;font-size:21px;color:#111827">Your order wasn't completed${first ? `, ${esc(first)}` : ""}</h1>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#374151">You started buying these papers but the payment didn't go through. They're still available — it takes less than a minute to finish:</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${final.map((i) => `<tr><td style="padding:9px 0;border-bottom:1px solid #e5e7eb;font-size:14px;color:#111827">${esc(i.label)}</td></tr>`).join("")}
      </table>
      <p style="margin:26px 0;text-align:center"><a href="${cartUrl}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 28px;border-radius:10px">Complete my purchase</a></p>
      <p style="margin:0 0 10px;font-size:13px;line-height:1.6;color:#374151"><strong>Had trouble paying?</strong> Try UPI (Google Pay, PhonePe, Paytm) — it works best. If money was deducted but you don't see your papers, it is automatically refunded by your bank (usually within 5–7 working days), or just reply to this email and we'll help.</p>
      <p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#6b7280">You're getting this one-time reminder because you started a checkout on ${esc(site.name)}${total ? ` (${formatINR(total)})` : ""}. We won't send more reminders for it.</p>
    </td></tr>
  </table></td></tr></table></body></html>`;
    const text = [
      `Your order wasn't completed`,
      ``,
      `You started buying these papers but the payment didn't go through:`,
      ...final.map((i) => `- ${i.label}`),
      ``,
      `Complete your purchase: ${cartUrl}`,
      ``,
      `Had trouble paying? Try UPI. If money was deducted but you don't see your papers, your bank refunds it automatically (usually 5-7 working days), or reply to this email.`,
      ``,
      `This is a one-time reminder.`,
    ].join("\n");

    const sent = await sendEmail({ to: email, toName: first || null, subject: "Your papers are waiting — complete your order", html, text });
    if (sent.ok) result.sent++;
    else {
      result.failed++;
      // Let a later run try again.
      await admin.from("orders").update({ reminder_sent_at: null }).in("id", claimed.map((r) => r.id as string));
    }
  }
  return result;
}
