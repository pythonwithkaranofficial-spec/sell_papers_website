"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { Icon } from "./Icon";

/** Coupon as returned by /api/coupon (display only — checkout re-checks everything on the server). */
export type AppliedCoupon = {
  code: string;
  description: string | null;
  discount_type: "percent" | "flat";
  discount_value: number;
  applies_to: "all" | "sets" | "bundles";
  class_level: "10" | "12" | null;
  subject_ids: string[] | null;
  min_amount_paise: number;
};

export type PricedItem = { kind: "paper" | "subject"; subjectId: string; classLevel: string; basePaise: number };

/** Same maths as the server: whole rupees off, never below ₹1. Returns 0 when the coupon doesn't apply. */
export function couponDiscount(c: AppliedCoupon | null, item: PricedItem | undefined) {
  if (!c || !item) return 0;
  if (c.applies_to === "sets" && item.kind !== "paper") return 0;
  if (c.applies_to === "bundles" && item.kind !== "subject") return 0;
  if (c.class_level && c.class_level !== item.classLevel) return 0;
  if (c.subject_ids?.length && !c.subject_ids.includes(item.subjectId)) return 0;
  if (item.basePaise < c.min_amount_paise) return 0;
  const raw = c.discount_type === "percent" ? (item.basePaise * Math.min(c.discount_value, 90)) / 100 : c.discount_value;
  return Math.max(0, Math.min(Math.floor(raw / 100) * 100, item.basePaise - 100));
}

type Ctx = { coupon: AppliedCoupon | null; summary: string; apply: (code: string) => Promise<string | null>; clear: () => void };
const CouponContext = createContext<Ctx>({ coupon: null, summary: "", apply: async () => "Coupons unavailable", clear: () => {} });
export const useCoupon = () => useContext(CouponContext);

const STORE = "cbse-coupon";

async function lookup(code: string) {
  const res = await fetch("/api/coupon", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
  return (await res.json().catch(() => ({ ok: false, error: "Could not check the coupon." }))) as
    | { ok: true; coupon: AppliedCoupon; summary: string }
    | { ok: false; error: string };
}

/** Holds the applied coupon for a page. Picks up ?coupon=CODE from the link, or the code applied earlier in this visit. */
export function CouponProvider({ initialCode, children }: { initialCode?: string; children: React.ReactNode }) {
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const [summary, setSummary] = useState("");

  async function apply(code: string) {
    const out = await lookup(code);
    if (!out.ok) return out.error;
    setCoupon(out.coupon);
    setSummary(out.summary);
    try {
      sessionStorage.setItem(STORE, out.coupon.code);
    } catch {}
    return null;
  }
  function clear() {
    setCoupon(null);
    setSummary("");
    try {
      sessionStorage.removeItem(STORE);
    } catch {}
  }

  useEffect(() => {
    let saved = initialCode || "";
    try {
      saved ||= new URL(window.location.href).searchParams.get("coupon") || ""; // share links: /classes/10/science?coupon=CODE
      saved ||= sessionStorage.getItem(STORE) || "";
    } catch {}
    if (!saved) return;
    let alive = true;
    lookup(saved).then((out) => {
      if (!alive) return;
      if (out.ok) {
        setCoupon(out.coupon);
        setSummary(out.summary);
      } else {
        try {
          sessionStorage.removeItem(STORE);
        } catch {}
      }
    });
    return () => {
      alive = false;
    };
  }, [initialCode]);

  return <CouponContext.Provider value={{ coupon, summary, apply, clear }}>{children}</CouponContext.Provider>;
}

/** "Have a coupon code?" box. */
export function CouponBox({ className = "" }: { className?: string }) {
  const { coupon, summary, apply, clear } = useCoupon();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (coupon) {
    return (
      <div className={`flex items-start justify-between gap-3 rounded-xl border border-dashed border-gold bg-gold-soft px-3 py-2.5 text-sm ${className}`} role="status">
        <span className="flex items-start gap-2">
          <Icon name="tag" className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
          <span>
            <strong className="font-semibold">{coupon.code}</strong> applied — {summary}
          </span>
        </span>
        <button type="button" onClick={clear} className="shrink-0 text-xs font-semibold text-muted underline underline-offset-2 hover:text-ink">
          Remove
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`flex items-center gap-1.5 text-sm font-semibold text-gold hover:underline ${className}`}>
        <Icon name="tag" className="h-4 w-4" /> Have a coupon code?
      </button>
    );
  }
  return (
    <form
      className={className}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(await apply(code));
        setBusy(false);
      }}
    >
      <div className="flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ""))}
          placeholder="Enter coupon code"
          autoFocus
          maxLength={32}
          className="w-full min-w-0 rounded-xl border border-[#cfcfcf] bg-white px-3 py-2 text-sm uppercase tracking-wider outline-none focus:border-gold"
          aria-label="Coupon code"
        />
        <button className="btn btn-primary !rounded-xl !px-4 !py-2 text-sm" disabled={busy || !code}>
          {busy ? "…" : "Apply"}
        </button>
      </div>
      {error && <p className="mt-1.5 text-xs text-red-700">{error}</p>}
    </form>
  );
}
