"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { addToCart } from "./cart-store";
import { couponDiscount, useCoupon, type PricedItem } from "./Coupon";
import { ExitSurvey, shouldAskExitSurvey } from "./ExitSurvey";

type Props = {
  type: "paper" | "subject" | "pack" | "combo";
  paperId?: string;
  /** set pack id, e.g. "class-10-science:6-10" (type "pack"), or combo id, e.g. "class-10-all" (type "combo") */
  packId?: string;
  subjectId?: string;
  label: string;
  className?: string;
  signedIn: boolean;
  returnTo: string;
  /** Lets the button show the coupon price (display only; the server decides the real price). */
  pricing?: PricedItem;
};

type CashfreeResult = { error?: { message?: string }; paymentDetails?: { paymentMessage?: string }; redirect?: boolean };
type CashfreeInstance = { checkout: (o: { paymentSessionId: string; redirectTarget: "_modal" | "_self" }) => Promise<CashfreeResult> };
declare global {
  interface Window {
    Cashfree?: (o: { mode: "sandbox" | "production" }) => CashfreeInstance;
  }
}

const scripts = new Map<string, Promise<boolean>>();
export function loadScript(src: string): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  let p = scripts.get(src);
  if (!p) {
    p = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => resolve(true);
      s.onerror = () => {
        scripts.delete(src);
        resolve(false);
      };
      document.body.appendChild(s);
    });
    scripts.set(src, p);
  }
  return p;
}
export const CASHFREE_JS = "https://sdk.cashfree.com/js/v3/cashfree.js";

let warmed = false;
/** Get everything ready while the buyer is still reading the page, so the click opens payment fast. */
export function warmUp() {
  if (warmed || typeof window === "undefined") return;
  warmed = true;
  for (const origin of ["https://sdk.cashfree.com", "https://api.cashfree.com", "https://sandbox.cashfree.com"]) {
    const l = document.createElement("link");
    l.rel = "preconnect";
    l.href = origin;
    l.crossOrigin = "anonymous";
    document.head.appendChild(l);
  }
  void loadScript(CASHFREE_JS); // Cashfree's checkout script (66 KB), cached for the click
  void fetch("/api/checkout", { method: "GET", cache: "no-store" }).catch(() => {}); // wake the server (no cold start)
}

export function BuyButton({ type, paperId, packId, subjectId, label, className, signedIn, returnTo, pricing }: Props) {
  const { coupon, clear: clearCoupon } = useCoupon();
  const discount = couponDiscount(coupon, pricing);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [askPhone, setAskPhone] = useState(false);
  const [phone, setPhone] = useState("");
  const [opening, setOpening] = useState(false);
  const [survey, setSurvey] = useState<string | null>(null); // order id of a payment the buyer left

  useEffect(() => {
    if (!signedIn) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(warmUp);
    else setTimeout(warmUp, 800);
  }, [signedIn]);

  async function confirm(body: Record<string, unknown>) {
    const v = await fetch("/api/checkout/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await v.json().catch(() => ({}));
    return { ok: v.ok, out };
  }

  async function buy() {
    setMsg(null);
    if (!signedIn) {
      router.push(`/login?next=${encodeURIComponent(returnTo)}`);
      return;
    }
    setBusy(true);
    setOpening(true);
    try {
      // Packs pay through the cart checkout (one payment that unlocks every set of the pack).
      const res = await fetch(type === "pack" || type === "combo" ? "/api/cart/checkout" : "/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          type === "pack" || type === "combo"
            ? { items: [{ kind: type, id: packId }], phone: askPhone ? phone : undefined, coupon: discount > 0 ? coupon?.code : undefined }
            : { type, paperId, subjectId, phone: askPhone ? phone : undefined, coupon: discount > 0 ? coupon?.code : undefined },
        ),
      });
      if (res.status === 401) {
        // Signed out (pages are pre-built, so the button can't always know in advance): go and sign in first.
        router.push(`/login?next=${encodeURIComponent(returnTo)}`);
        setBusy(false);
        setOpening(false);
        return;
      }
      const order = await res.json();
      if (order.needPhone) {
        setAskPhone(true);
        if (askPhone) setMsg({ ok: false, text: order.error });
        setBusy(false);
        setOpening(false);
        return;
      }
      if (order.couponError) {
        clearCoupon();
        throw new Error(`${order.error} The coupon has been removed — you can buy at the normal price.`);
      }
      if (order.stale && order.quote) {
        // A pack that can't be bought right now (e.g. some sets already owned): say exactly why.
        const why = (order.quote.lines as { status: string; note: string | null }[]).find((l) => l.status !== "ok")?.note;
        throw new Error(why || order.error || "This item can't be bought right now.");
      }
      if (!res.ok) throw new Error(order.error || "Could not start payment");
      setAskPhone(false);

      if (!(await loadScript(CASHFREE_JS)) || !window.Cashfree) throw new Error("Could not load the payment window. Check your connection.");
      const cashfree = window.Cashfree({ mode: order.mode });
      const done = cashfree.checkout({ paymentSessionId: order.paymentSessionId, redirectTarget: "_modal" });
      setTimeout(() => setOpening(false), 600); // Cashfree's window is now on screen
      await done;
      // Whatever the popup reports, ask our server — it checks with Cashfree before unlocking anything.
      const { ok, out } = await confirm({ gateway: "cashfree", orderId: order.orderId });
      setBusy(false);
      if (ok) {
        setMsg({ ok: true, text: "Payment successful! Your papers are ready in My papers." });
        window.dispatchEvent(new Event("cbse-owned-changed")); // show "Owned" and download buttons straight away
        router.refresh();
      } else {
        setMsg({ ok: false, text: out.error || "Payment not completed." });
        // The buyer left without paying (not a server error): ask once, optionally, what happened.
        if (out.status && shouldAskExitSurvey()) setSurvey(order.orderId);
      }
    } catch (e) {
      setOpening(false);
      setBusy(false);
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Something went wrong" });
    }
  }

  return (
    <div>
      {askPhone && (
        <label className="mb-2 block text-left">
          <span className="text-xs font-semibold text-ink-soft">Mobile number (needed by the payment gateway, asked once)</span>
          <span className="mt-0.5 block text-[11px] text-muted">Digital product: all sales are final — no refunds after successful payment.</span>
          <span className="mt-1 flex items-center overflow-hidden rounded-lg border border-line bg-white focus-within:border-ink">
            <span className="px-2 text-sm text-muted">+91</span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="10-digit mobile number"
              autoFocus
              className="w-full py-2 pr-2 text-sm outline-none"
            />
          </span>
        </label>
      )}
      <button type="button" onClick={buy} disabled={busy || (askPhone && phone.length !== 10)} className={className ?? "btn btn-primary w-full"}>
        {busy ? (
          <>
            <Spinner /> {opening ? "Opening secure payment…" : "Complete payment in the window…"}
          </>
        ) : askPhone ? (
          "Continue to payment"
        ) : discount > 0 && pricing ? (
          <>
            {label.replace(/ · ₹[\d,]+$/, "")} · <span className="font-normal line-through opacity-70">₹{(pricing.basePaise / 100).toLocaleString("en-IN")}</span>{" "}
            ₹{((pricing.basePaise - discount) / 100).toLocaleString("en-IN")}
          </>
        ) : (
          label
        )}
      </button>
      {discount > 0 && coupon && !busy && (
        <p className="mt-1 text-center text-[11px] font-medium text-gold">Coupon {coupon.code}: you save ₹{(discount / 100).toLocaleString("en-IN")}</p>
      )}
      {opening && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/35 backdrop-blur-[2px]" role="status" aria-live="polite">
          <div className="card flex items-center gap-3 px-6 py-4 text-sm font-medium">
            <Spinner /> Opening secure payment… please don&apos;t close this page
          </div>
        </div>
      )}
      {survey && (
        <ExitSurvey
          orderId={survey}
          itemLabel={label.replace(/ · ₹[\d,]+$/, "")}
          sampleSubjectId={subjectId ?? pricing?.subjectId}
          onClose={() => setSurvey(null)}
          onRetry={() => {
            setSurvey(null);
            void buy();
          }}
          onSaveForLater={
            pricing
              ? () => {
                  addToCart(
                    (type === "pack" || type === "combo") && packId
                      ? { kind: type, id: packId, subjectId: type === "combo" ? "" : pricing.subjectId }
                      : type === "paper" && paperId
                        ? { kind: "paper", id: paperId, subjectId: pricing.subjectId }
                        : { kind: "subject", id: pricing.subjectId, subjectId: pricing.subjectId },
                  );
                  setSurvey(null);
                }
              : undefined
          }
        />
      )}
      {msg && (
        <p className={`mt-2 text-xs ${msg.ok ? "font-semibold text-teal" : "text-red-700"}`} role="status">
          {msg.text}
        </p>
      )}
    </div>
  );
}

export function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
