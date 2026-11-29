"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

async function call(body: Record<string, unknown>) {
  const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || "Request failed");
  return out as Record<string, unknown>;
}

export type CouponRow = {
  id: string;
  code: string;
  description: string | null;
  summary: string;
  discount_type: "percent" | "flat";
  discount_value: number;
  applies_to: "all" | "sets" | "bundles";
  class_level: string | null;
  subject_ids: string[] | null;
  min_amount_paise: number;
  max_uses: number | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  used: number;
  discountGiven: number;
  status: "active" | "paused" | "expired" | "scheduled" | "usedup";
};

const toLocalInput = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

const EMPTY = {
  id: "",
  code: "",
  description: "",
  discountType: "percent",
  discountValue: "",
  appliesTo: "all",
  classLevel: "",
  subjectIds: [] as string[],
  minAmount: "",
  maxUses: "",
  startsAt: "",
  endsAt: "",
};

export function CouponManager({ coupons, subjects }: { coupons: CouponRow[]; subjects: { id: string; label: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof EMPTY, v: string | string[]) => setF((x) => ({ ...x, [k]: v }));

  async function run(body: Record<string, unknown>, after?: () => void) {
    setBusy(true);
    setMsg(null);
    try {
      const out = await call(body);
      setMsg({ ok: true, text: String(out.message) });
      after?.();
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" });
    } finally {
      setBusy(false);
    }
  }

  function edit(c: CouponRow) {
    setF({
      id: c.id,
      code: c.code,
      description: c.description ?? "",
      discountType: c.discount_type,
      discountValue: String(c.discount_type === "flat" ? c.discount_value / 100 : c.discount_value),
      appliesTo: c.applies_to,
      classLevel: c.class_level ?? "",
      subjectIds: c.subject_ids ?? [],
      minAmount: c.min_amount_paise ? String(c.min_amount_paise / 100) : "",
      maxUses: c.max_uses ? String(c.max_uses) : "",
      startsAt: toLocalInput(c.starts_at),
      endsAt: toLocalInput(c.ends_at),
    });
    setMsg(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const input = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-ink";
  const STATUS: Record<CouponRow["status"], [string, string]> = {
    active: ["Active", "bg-teal-soft text-teal"],
    paused: ["Paused", "bg-paper-deep text-muted"],
    expired: ["Expired", "bg-red-50 text-red-700"],
    scheduled: ["Scheduled", "bg-gold-soft text-gold"],
    usedup: ["Used up", "bg-paper-deep text-muted"],
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
      <form
        className="card h-fit p-5"
        onSubmit={(e) => {
          e.preventDefault();
          run({ action: "coupon-save", ...f, id: f.id || undefined }, () => setF(EMPTY));
        }}
      >
        <h3 className="font-display text-xl font-semibold">{f.id ? `Edit ${f.code}` : "Create a coupon"}</h3>
        <p className="mt-1 text-xs text-muted">Every coupon works once per account. Customers enter it on a subject page before paying.</p>
        <div className="mt-4 space-y-3 text-sm">
          <label className="block">
            <span className="font-medium">Code</span>
            <input
              className={`${input} mt-1 uppercase tracking-wider`}
              value={f.code}
              onChange={(e) => set("code", e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
              placeholder="e.g. BOARD20"
              required
              maxLength={32}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="font-medium">Discount</span>
              <select className={`${input} mt-1`} value={f.discountType} onChange={(e) => set("discountType", e.target.value)}>
                <option value="percent">% off</option>
                <option value="flat">₹ off (flat)</option>
              </select>
            </label>
            <label className="block">
              <span className="font-medium">{f.discountType === "percent" ? "Percent" : "Rupees"}</span>
              <input
                className={`${input} mt-1`}
                inputMode="numeric"
                value={f.discountValue}
                onChange={(e) => set("discountValue", e.target.value.replace(/[^\d]/g, ""))}
                placeholder={f.discountType === "percent" ? "20" : "100"}
                required
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="font-medium">Works on</span>
              <select className={`${input} mt-1`} value={f.appliesTo} onChange={(e) => set("appliesTo", e.target.value)}>
                <option value="all">Sets and bundles</option>
                <option value="sets">Single sets only</option>
                <option value="bundles">Bundles only</option>
              </select>
            </label>
            <label className="block">
              <span className="font-medium">Class</span>
              <select className={`${input} mt-1`} value={f.classLevel} onChange={(e) => set("classLevel", e.target.value)}>
                <option value="">Both classes</option>
                <option value="10">Class 10 only</option>
                <option value="12">Class 12 only</option>
              </select>
            </label>
          </div>
          <label className="block">
            <span className="font-medium">Only these subjects (optional)</span>
            <select
              multiple
              className={`${input} mt-1 h-28`}
              value={f.subjectIds}
              onChange={(e) => set("subjectIds", [...e.target.selectedOptions].map((o) => o.value))}
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted">Leave empty for all subjects. Hold Ctrl to pick several.</span>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="font-medium">Min. order ₹</span>
              <input className={`${input} mt-1`} inputMode="numeric" value={f.minAmount} onChange={(e) => set("minAmount", e.target.value.replace(/[^\d]/g, ""))} placeholder="none" />
            </label>
            <label className="block">
              <span className="font-medium">Total uses</span>
              <input className={`${input} mt-1`} inputMode="numeric" value={f.maxUses} onChange={(e) => set("maxUses", e.target.value.replace(/[^\d]/g, ""))} placeholder="unlimited" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="font-medium">Starts</span>
              <input type="datetime-local" className={`${input} mt-1`} value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
            </label>
            <label className="block">
              <span className="font-medium">Ends</span>
              <input type="datetime-local" className={`${input} mt-1`} value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
            </label>
          </div>
          <label className="block">
            <span className="font-medium">Note for you (optional)</span>
            <input className={`${input} mt-1`} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="e.g. WhatsApp group launch offer" maxLength={200} />
          </label>
          <div className="flex gap-2">
            <button className="btn btn-gold flex-1" disabled={busy}>
              {busy ? "Saving…" : f.id ? "Save changes" : "Create coupon"}
            </button>
            {f.id && (
              <button type="button" className="btn btn-outline" onClick={() => setF(EMPTY)}>
                Cancel
              </button>
            )}
          </div>
        </div>
        {msg && <p className={`mt-4 rounded-lg p-3 text-sm ${msg.ok ? "bg-teal-soft text-teal" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      </form>

      <div className="card overflow-hidden">
        <div className="border-b border-line p-4">
          <h3 className="font-display text-xl font-semibold">Your coupons ({coupons.length})</h3>
          <p className="mt-1 text-xs text-muted">
            Share the code, or a link with it built in, e.g. <code>/classes/10/science?coupon=CODE</code>
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-paper text-left text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="p-3">Code</th>
                <th className="p-3">Gives</th>
                <th className="p-3">Valid</th>
                <th className="p-3">Used</th>
                <th className="p-3">Status</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {coupons.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-muted">
                    No coupons yet — create one on the left.
                  </td>
                </tr>
              )}
              {coupons.map((c) => {
                const [label, cls] = STATUS[c.status];
                return (
                  <tr key={c.id} className="border-t border-line align-top">
                    <td className="p-3">
                      <p className="font-mono font-semibold">{c.code}</p>
                      {c.description && <p className="text-xs text-muted">{c.description}</p>}
                    </td>
                    <td className="p-3">
                      {c.summary}
                      {c.subject_ids?.length ? <p className="text-xs text-muted">{c.subject_ids.length} subject(s) only</p> : null}
                    </td>
                    <td className="whitespace-nowrap p-3 text-xs text-muted">
                      {c.starts_at ? new Date(c.starts_at).toLocaleDateString("en-IN") : "now"} → {c.ends_at ? new Date(c.ends_at).toLocaleDateString("en-IN") : "no end"}
                    </td>
                    <td className="p-3">
                      <span className="font-semibold">{c.used}</span>
                      {c.max_uses ? ` / ${c.max_uses}` : ""}
                      {c.discountGiven > 0 && <p className="text-xs text-muted">{rupees(c.discountGiven)} given</p>}
                    </td>
                    <td className="p-3">
                      <span className={`chip ${cls}`}>{label}</span>
                    </td>
                    <td className="whitespace-nowrap p-3 text-right text-xs font-semibold">
                      <button className="text-ink-soft hover:underline" disabled={busy} onClick={() => edit(c)}>
                        Edit
                      </button>
                      <span className="mx-1.5 text-line">|</span>
                      <button className="text-ink-soft hover:underline" disabled={busy} onClick={() => run({ action: "coupon-toggle", id: c.id, isActive: !c.is_active })}>
                        {c.is_active ? "Pause" : "Resume"}
                      </button>
                      <span className="mx-1.5 text-line">|</span>
                      <button
                        className="text-red-700 hover:underline"
                        disabled={busy}
                        onClick={() => confirm(`Delete coupon ${c.code}? It stops working immediately.`) && run({ action: "coupon-delete", id: c.id })}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
