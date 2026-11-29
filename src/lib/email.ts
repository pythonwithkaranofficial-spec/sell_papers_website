import "server-only";
import { setTitle, subjectById } from "./catalog";
import { SETS_PER_SUBJECT, formatINR, site } from "./site";
import { createAdminClient } from "./supabase/server";

/**
 * Transactional email through Brevo's API (free plan: 300 emails/day, shared with sign-in emails).
 * Needs BREVO_API_KEY (restricted to "Transactional email") and EMAIL_FROM (a sender verified in Brevo).
 * Never throws: a failed email must never break a payment.
 */
export const isEmailConfigured = Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM);

export async function sendEmail(msg: { to: string; toName?: string | null; subject: string; html: string; text: string }) {
  if (!isEmailConfigured) return { ok: false as const, reason: "email not configured" };
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": process.env.BREVO_API_KEY!, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: site.name, email: process.env.EMAIL_FROM },
        to: [{ email: msg.to, ...(msg.toName ? { name: msg.toName } : {}) }],
        subject: msg.subject,
        htmlContent: msg.html,
        textContent: msg.text,
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      // e.g. 401 "Key not found" (expired/deleted key) — visible in Vercel's logs
      console.error("Brevo email failed", res.status, body.slice(0, 200));
      return { ok: false as const, reason: `Brevo ${res.status}` };
    }
    return { ok: true as const };
  } catch (e) {
    console.error("Brevo email failed", e instanceof Error ? e.message : e);
    return { ok: false as const, reason: "network" };
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Row = {
  id: string;
  user_id: string;
  item_type: "paper" | "subject";
  subject_id: string | null;
  amount_paise: number;
  discount_paise: number | null;
  list_amount_paise: number | null;
  coupon_code: string | null;
  paid_at: string | null;
  papers: { set_no: number; subject_id: string } | null;
};

/** "Your papers are ready" email for the orders just paid (one email per payment, even for a cart). */
export async function sendOrderConfirmation(orderIds: string[], gatewayOrderId: string, paymentId: string) {
  if (!isEmailConfigured || !orderIds.length) return;
  const admin = createAdminClient();
  const { data } = await admin
    .from("orders")
    .select("id,user_id,item_type,subject_id,amount_paise,discount_paise,list_amount_paise,coupon_code,paid_at,papers(set_no,subject_id)")
    .in("id", orderIds);
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length) return;
  const userId = rows[0].user_id;
  const [{ data: u }, { data: profile }] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
  ]);
  const email = u?.user?.email;
  if (!email) return;
  const name = (profile?.full_name as string | null) || null;

  const items = rows.map((r) => {
    const subject = subjectById(r.subject_id ?? r.papers?.subject_id ?? "");
    const label =
      r.item_type === "subject"
        ? `Class ${subject?.classLevel ?? ""} ${subject?.name ?? "Subject"} — all ${SETS_PER_SUBJECT} sets`
        : subject && r.papers
          ? `Class ${subject.classLevel} ${setTitle(subject, r.papers.set_no)}`
          : "Practice set";
    const list = r.list_amount_paise ?? r.amount_paise + (r.discount_paise ?? 0);
    return { label, paid: r.amount_paise, list, discount: r.discount_paise ?? 0 };
  });
  const total = items.reduce((n, i) => n + i.paid, 0);
  const discount = items.reduce((n, i) => n + i.discount, 0);
  const coupon = rows.find((r) => r.coupon_code)?.coupon_code ?? null;
  const when = new Date(rows[0].paid_at ?? Date.now()).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
  const ref = gatewayOrderId.slice(0, 8).toUpperCase();
  const papersUrl = `${site.url}/account`;
  const count = items.length;

  const rowsHtml = items
    .map(
      (i) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #e5e7eb;font-size:14px;color:#111827">${esc(i.label)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #e5e7eb;font-size:14px;color:#111827;text-align:right;white-space:nowrap">
          ${i.discount > 0 ? `<span style="color:#9ca3af;text-decoration:line-through;margin-right:6px">${formatINR(i.list)}</span>` : ""}${formatINR(i.paid)}
        </td></tr>`,
    )
    .join("");

  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fb;padding:24px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden">
    <tr><td style="background:#0b1426;padding:20px 28px;color:#ffffff;font-size:16px;font-weight:bold">${esc(site.name)}</td></tr>
    <tr><td style="padding:28px">
      <p style="margin:0 0 6px;font-size:13px;color:#1d4ed8;font-weight:bold;letter-spacing:.06em;text-transform:uppercase">Payment successful</p>
      <h1 style="margin:0 0 12px;font-size:22px;color:#111827">Your papers are ready${name ? `, ${esc(name.split(" ")[0])}` : ""}!</h1>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#374151">Thank you for your purchase. ${count === 1 ? "Your paper is" : `All ${count} items are`} unlocked in <strong>My papers</strong> — download the Word file and the PDF with the answer key as often as you like.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}
        ${discount > 0 ? `<tr><td style="padding:10px 0 0;font-size:14px;color:#1d4ed8">Coupon ${esc(coupon ?? "")}</td><td style="padding:10px 0 0;font-size:14px;color:#1d4ed8;text-align:right">−${formatINR(discount)}</td></tr>` : ""}
        <tr><td style="padding:12px 0 0;font-size:15px;font-weight:bold;color:#111827">Total paid</td><td style="padding:12px 0 0;font-size:18px;font-weight:bold;color:#111827;text-align:right">${formatINR(total)}</td></tr>
      </table>
      <p style="margin:26px 0;text-align:center"><a href="${papersUrl}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 28px;border-radius:10px">Open My papers</a></p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:10px">
        <tr><td style="padding:14px 16px;font-size:12px;line-height:1.7;color:#6b7280">
          Order reference: <strong style="color:#111827">${ref}</strong><br>
          Payment ID (Cashfree): <strong style="color:#111827">${esc(paymentId || "—")}</strong><br>
          Paid on: ${esc(when)}<br>
          Account: ${esc(email)}
        </td></tr>
      </table>
      <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#6b7280">Your downloads are personalised with your email and are for your personal use only. Digital product — all sales are final. Questions? Just reply to this email.</p>
    </td></tr>
  </table></td></tr></table></body></html>`;

  const text = [
    `Payment successful — your papers are ready!`,
    ``,
    ...items.map((i) => `- ${i.label}: ${formatINR(i.paid)}`),
    ...(discount > 0 ? [`Coupon ${coupon ?? ""}: -${formatINR(discount)}`] : []),
    `Total paid: ${formatINR(total)}`,
    ``,
    `Open My papers: ${papersUrl}`,
    ``,
    `Order reference: ${ref}`,
    `Payment ID (Cashfree): ${paymentId || "-"}`,
    `Paid on: ${when}`,
    `Account: ${email}`,
    ``,
    `Your downloads are personalised with your email and are for your personal use only. All sales are final.`,
  ].join("\n");

  await sendEmail({
    to: email,
    toName: name,
    subject: count === 1 ? `Your CBSE paper is ready — Order ${ref}` : `Your ${count} CBSE papers are ready — Order ${ref}`,
    html,
    text,
  });
}
