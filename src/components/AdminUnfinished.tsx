import Link from "next/link";
import { listAllUsers } from "@/lib/admin";
import { formatINR } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/server";
import { REMINDERS_START, loadUnfinished } from "@/lib/unfinished";

type Admin = ReturnType<typeof createAdminClient>;

const REASON: Record<string, string> = {
  payment_failed: "Payment failed",
  see_sample: "Wanted a sample first",
  price: "Price too high",
  later: "Will buy later",
  help: "Needed help",
  other: "Other",
};

const fmt = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** Admin tab: people who started paying in the last 30 days but didn't finish. */
export async function UnfinishedCheckouts({ admin }: { admin: Admin }) {
  const [{ columnsReady, checkouts, error }, users, { data: profiles }] = await Promise.all([
    loadUnfinished(admin, { sinceDays: 30 }),
    listAllUsers(admin).catch(() => []),
    admin.from("profiles").select("id,full_name,phone").limit(20000),
  ]);
  if (error) return <div className="card p-6 text-sm text-red-700">Could not load unfinished checkouts: {error}</div>;
  const emailOf = new Map(users.map((u) => [u.id, u.email ?? ""]));
  const prof = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const open = checkouts.filter((c) => !c.paidLater);
  const recovered = checkouts.length - open.length;
  const lost = open.reduce((n, c) => n + c.amountPaise, 0);
  const reminded = checkouts.filter((c) => c.reminderSentAt).length;

  const cards: [string, string, string][] = [
    ["Not paid yet", String(open.length), `${formatINR(lost)} in total`],
    ["Paid later", String(recovered), "came back and bought"],
    ["Reminders sent", String(reminded), "one per person, ~2 h later"],
  ];

  return (
    <>
      <p className="mb-5 text-sm text-ink-soft">
        People who started paying in the last 30 days but didn&apos;t finish. About 2 hours later each gets <strong>one</strong> reminder email with a
        link that refills their cart (for checkouts from {fmt(REMINDERS_START)} onwards). You can also contact them yourself.
      </p>
      {!columnsReady && (
        <div className="card mb-5 p-4 text-sm text-ink-soft">
          <strong className="text-ink">One-time setup needed for reminders:</strong> run <code>website/supabase/migrations/0006_checkout_reminders.sql</code> in
          Supabase → SQL Editor. The list below works already.
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map(([label, value, note]) => (
          <div key={label} className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>
            <p className="font-display mt-2 text-3xl font-semibold">{value}</p>
            <p className="mt-1 text-xs text-muted">{note}</p>
          </div>
        ))}
      </div>

      <div className="card mt-6 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-paper text-left text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="p-3">Started</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Items</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3">Why they left</th>
                <th className="p-3">Reminder</th>
              </tr>
            </thead>
            <tbody>
              {checkouts.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-muted">
                    No unfinished checkouts in the last 30 days.
                  </td>
                </tr>
              )}
              {checkouts.map((c) => {
                const email = emailOf.get(c.userId) ?? "";
                const p = prof.get(c.userId);
                return (
                  <tr key={c.gid} className={`border-t border-line align-top ${c.paidLater ? "opacity-60" : ""}`}>
                    <td className="whitespace-nowrap p-3 text-muted">{fmt(c.createdAt)}</td>
                    <td className="p-3">
                      {email ? (
                        <Link href={`/admin?tab=access&email=${encodeURIComponent(email)}`} className="font-medium underline decoration-line underline-offset-4 hover:decoration-gold">
                          {email}
                        </Link>
                      ) : (
                        <span className="text-muted">Deleted account</span>
                      )}
                      {(p?.full_name as string | null) && <p className="text-xs text-muted">{p?.full_name as string}</p>}
                      {(p?.phone as string | null) && <p className="text-xs text-muted">+91 {p?.phone as string}</p>}
                    </td>
                    <td className="p-3">
                      <ul className="space-y-0.5">
                        {c.items.map((i, n) => (
                          <li key={n} className={i.owned ? "text-muted line-through" : ""}>
                            {i.label}
                          </li>
                        ))}
                      </ul>
                      {c.items.length > 1 && <p className="mt-1 text-xs text-muted">Cart · {c.items.length} items</p>}
                    </td>
                    <td className="whitespace-nowrap p-3">{formatINR(c.amountPaise)}</td>
                    <td className="p-3">
                      {c.paidLater ? (
                        <span className="chip bg-teal-soft text-teal">Paid later</span>
                      ) : c.status === "failed" ? (
                        <span className="chip bg-red-50 text-red-700">Payment failed</span>
                      ) : (
                        <span className="chip bg-paper-deep text-muted">Not paid</span>
                      )}
                    </td>
                    <td className="p-3 text-xs">{c.reason ? <span className="chip bg-gold-soft text-gold">{REASON[c.reason] ?? c.reason}</span> : <span className="text-muted">—</span>}</td>
                    <td className="whitespace-nowrap p-3 text-xs text-muted">{c.reminderSentAt ? `Sent ${fmt(c.reminderSentAt)}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
