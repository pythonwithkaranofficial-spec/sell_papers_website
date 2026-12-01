"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { SUBJECTS, subjectById } from "@/lib/catalog";
import { cartKey, type CartLine, type CartQuote } from "@/lib/cart-shared";
import { isComboId } from "@/lib/combos";
import { packLabel, parsePackId } from "@/lib/packs";
import { formatINR } from "@/lib/site";
import { CASHFREE_JS, Spinner, loadScript, warmUp } from "./BuyButton";
import { addToCart, removeFromCart, useCart } from "./cart-store";
import { CouponBox, useCoupon } from "./Coupon";
import { ExitSurvey, shouldAskExitSurvey } from "./ExitSurvey";
import { Icon } from "./Icon";
import { SubjectCover } from "./SubjectCover";

const noop = () => () => {};
/** false while the page is first drawn on the server, true once running in the browser (the cart lives in the browser). */
const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

type Done = { count: number; total: number };

export function CartView() {
  const hydrated = useHydrated();
  const cart = useCart();
  const { coupon, clear: clearCoupon } = useCoupon();
  const router = useRouter();
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [quoteFor, setQuoteFor] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [askPhone, setAskPhone] = useState(false);
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [survey, setSurvey] = useState<{ orderId: string; label: string; subjectId?: string } | null>(null);

  // Links from reminder emails: /cart?add=s:<subject>,p:<paper>:<subject> puts those items back in the cart.
  useEffect(() => {
    const url = new URL(window.location.href);
    const add = url.searchParams.get("add");
    if (!add) return;
    for (const part of add.split(",").slice(0, 60)) {
      const [k, id, subj] = part.split(":");
      if (k === "k") {
        const packIdStr = part.slice(2);
        const ref = parsePackId(packIdStr);
        if (ref && subjectById(ref.subjectId)) addToCart({ kind: "pack", id: packIdStr, subjectId: ref.subjectId });
        continue;
      }
      if (k === "c" && isComboId(id ?? "")) { addToCart({ kind: "combo", id: id!, subjectId: "" }); continue; }
      if (k === "s" && subjectById(id ?? "")) addToCart({ kind: "subject", id: id!, subjectId: id! });
      else if (k === "p" && /^[0-9a-f-]{36}$/i.test(id ?? "") && subjectById(subj ?? "")) addToCart({ kind: "paper", id: id!, subjectId: subj! });
    }
    url.searchParams.delete("add");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);

  const items = useMemo(() => cart.map(({ kind, id }) => ({ kind, id })), [cart]);
  const request = JSON.stringify({ items, coupon: coupon?.code ?? null });

  // Live prices from the server whenever the cart or the coupon changes.
  useEffect(() => {
    if (!hydrated || !items.length) return;
    const ctrl = new AbortController();
    fetch("/api/cart/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: request, signal: ctrl.signal })
      .then(async (r) => {
        const out = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(out.error || "Could not load your cart.");
        setQuote(out as CartQuote);
        setQuoteFor(request);
        setLoadError(null);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setLoadError(e instanceof Error ? e.message : "Could not load your cart.");
      });
    return () => ctrl.abort();
  }, [hydrated, items.length, request]);

  useEffect(() => {
    if (!quote?.signedIn) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(warmUp);
    else setTimeout(warmUp, 800);
  }, [quote?.signedIn]);

  if (done) return <Success done={done} />;
  if (!hydrated) return <Skeleton />;
  if (!cart.length) return <Empty />;

  const fresh = quote && quoteFor === request;
  // Lines in the order the buyer added them; until prices arrive, show placeholders.
  const lineFor = new Map((quote?.lines ?? []).map((l) => [l.key, l]));
  const buyable = (quote?.lines ?? []).filter((l) => l.status === "ok" && lineFor.has(l.key));
  const blocked = (quote?.lines ?? []).filter((l) => l.status !== "ok");
  const count = buyable.length;

  async function confirmPayment(orderId: string) {
    const v = await fetch("/api/checkout/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gateway: "cashfree", orderId }) });
    const out = await v.json().catch(() => ({}));
    return { ok: v.ok, out };
  }

  async function checkout() {
    if (!quote || !fresh) return;
    setMsg(null);
    if (!quote.signedIn) {
      router.push("/login?next=/cart");
      return;
    }
    const paying = buyable;
    setBusy(true);
    setOpening(true);
    try {
      const res = await fetch("/api/cart/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: paying.map(({ kind, id }) => ({ kind, id })),
          coupon: quote.coupon ? quote.coupon.code : undefined,
          phone: askPhone ? phone : undefined,
        }),
      });
      const order = await res.json().catch(() => ({}));
      if (order.needPhone) {
        setAskPhone(true);
        if (askPhone) setMsg(order.error);
        return;
      }
      if (order.stale && order.quote) {
        setQuote(order.quote as CartQuote);
        setQuoteFor(request);
        throw new Error(order.error);
      }
      if (order.couponError) {
        clearCoupon();
        throw new Error(`${order.error} The coupon has been removed — check the new total and pay again.`);
      }
      if (!res.ok) throw new Error(order.error || "Could not start payment.");
      setAskPhone(false);

      if (!(await loadScript(CASHFREE_JS)) || !window.Cashfree) throw new Error("Could not load the payment window. Check your connection.");
      const cashfree = window.Cashfree({ mode: order.mode });
      const closed = cashfree.checkout({ paymentSessionId: order.paymentSessionId, redirectTarget: "_modal" });
      setTimeout(() => setOpening(false), 600);
      await closed;
      // Whatever the popup says, ask our server — it checks with Cashfree before unlocking anything.
      const { ok, out } = await confirmPayment(order.orderId);
      if (!ok) {
        // Left without paying (not a server error): ask once, optionally, what happened.
        if (out.status && shouldAskExitSurvey())
          setSurvey({ orderId: order.orderId, label: paying.map((l) => l.title).join(", ").slice(0, 120), subjectId: paying[0]?.subjectId });
        throw new Error(out.error || "Payment not completed.");
      }
      removeFromCart(paying.map((l) => l.key));
      clearCoupon();
      setDone({ count: paying.length, total: order.amount });
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
      setOpening(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_360px] lg:items-start">
      <section aria-label="Items in your cart">
        <ul className="card divide-y divide-line overflow-hidden">
          {cart.map((c) => {
            const key = cartKey(c);
            const line = lineFor.get(key);
            return <Row key={key} line={line} subjectId={c.subjectId} kind={c.kind} itemKey={key} itemId={c.id} disabled={busy} />;
          })}
        </ul>
        {blocked.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold/30 bg-gold-soft px-4 py-3 text-sm">
            <span>
              {blocked.length} {blocked.length === 1 ? "item can't" : "items can't"} be bought and {blocked.length === 1 ? "is" : "are"} not counted in the total.
            </span>
            <button type="button" className="font-semibold text-gold underline underline-offset-2" onClick={() => removeFromCart(blocked.map((l) => l.key))} disabled={busy}>
              Remove {blocked.length === 1 ? "it" : "them"}
            </button>
          </div>
        )}
        <Link href="/papers" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-gold">
          ← Continue shopping
        </Link>
      </section>

      <aside className="card p-6 lg:sticky lg:top-24" aria-label="Order summary">
        <h2 className="font-display text-xl font-semibold">Order summary</h2>
        {loadError && !quote ? (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{loadError}</p>
        ) : (
          <dl className={`mt-4 space-y-2.5 text-sm transition-opacity ${fresh ? "" : "opacity-50"}`}>
            <div className="flex justify-between">
              <dt className="text-ink-soft">
                {count} {count === 1 ? "item" : "items"}
              </dt>
              <dd>
                {quote && quote.comparePaise > quote.subtotalPaise && <span className="mr-2 text-muted line-through">{formatINR(quote.comparePaise)}</span>}
                <span className="font-semibold">{quote ? formatINR(quote.subtotalPaise) : "…"}</span>
              </dd>
            </div>
            {quote && quote.comparePaise > quote.subtotalPaise && (
              <div className="flex justify-between text-teal">
                <dt>Launch price saving</dt>
                <dd>−{formatINR(quote.comparePaise - quote.subtotalPaise)}</dd>
              </div>
            )}
            {quote?.coupon && quote.discountPaise > 0 && (
              <div className="flex justify-between text-gold">
                <dt>Coupon {quote.coupon.code}</dt>
                <dd>−{formatINR(quote.discountPaise)}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between border-t border-line pt-3">
              <dt className="font-semibold">Total</dt>
              <dd className="font-display text-3xl font-semibold">{quote ? formatINR(quote.totalPaise) : "…"}</dd>
            </div>
            <p className="text-right text-xs text-muted">Inclusive of all taxes · one payment for everything</p>
          </dl>
        )}

        <div className="mt-4">
          <CouponBox />
          {quote?.couponError && coupon && <p className="mt-1.5 text-xs text-red-700">{quote.couponError}</p>}
        </div>

        {askPhone && (
          <label className="mt-4 block text-left">
            <span className="text-xs font-semibold text-ink-soft">Mobile number (needed by the payment gateway, asked once)</span>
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

        <button
          type="button"
          className="btn btn-gold btn-lg mt-4 w-full"
          onClick={checkout}
          disabled={busy || !fresh || count === 0 || (askPhone && phone.length !== 10)}
        >
          {busy ? (
            <>
              <Spinner /> {opening ? "Opening secure payment…" : "Complete payment in the window…"}
            </>
          ) : !quote ? (
            "Loading prices…"
          ) : count === 0 ? (
            "Nothing to pay for"
          ) : !quote.signedIn ? (
            <>
              <Icon name="lock" className="h-4 w-4" /> Sign in to check out
            </>
          ) : askPhone ? (
            "Continue to payment"
          ) : (
            <>
              <Icon name="lock" className="h-4 w-4" /> Checkout · {formatINR(quote.totalPaise)}
            </>
          )}
        </button>
        {msg && (
          <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">
            {msg}
          </p>
        )}
        <div className="mt-5 space-y-2 border-t border-line pt-4 text-xs text-muted">
          <p className="flex items-center gap-2">
            <Icon name="bolt" className="h-4 w-4 shrink-0 text-gold" /> Every item unlocks in My papers right after payment
          </p>
          <p className="flex items-start gap-2">
            <Icon name="refresh" className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
            <span>
              <strong className="font-semibold text-ink-soft">All sales are final</strong> — digital product, no refunds after successful payment (
              <Link href="/refund-policy" className="underline underline-offset-2 hover:text-ink">
                policy
              </Link>
              ). Please check the items before you pay.
            </span>
          </p>
        </div>
      </aside>

      {survey && (
        <ExitSurvey
          orderId={survey.orderId}
          itemLabel={survey.label}
          sampleSubjectId={survey.subjectId}
          onClose={() => setSurvey(null)}
          onRetry={() => {
            setSurvey(null);
            void checkout();
          }}
        />
      )}
      {opening && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/35 backdrop-blur-[2px]" role="status" aria-live="polite">
          <div className="card flex items-center gap-3 px-6 py-4 text-sm font-medium">
            <Spinner /> Opening secure payment… please don&apos;t close this page
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ line, subjectId, kind, itemKey, itemId, disabled }: { line?: CartLine; subjectId: string; kind: string; itemKey: string; itemId: string; disabled: boolean }) {
  const subject = subjectById(subjectId);
  const ok = line?.status === "ok";
  const comboClass = kind === "combo" ? itemId.split("-")[1] : null; // "class-10-all" → "10"
  const coverSubject = subject ?? (comboClass ? SUBJECTS.find((s) => s.classLevel === comboClass) : undefined);
  const href = subject ? `/classes/${subject.classLevel}/${subject.slug}` : comboClass ? `/classes/${comboClass}` : "/papers";
  return (
    <li className={`flex gap-4 p-4 sm:p-5 ${line && !ok ? "bg-paper/60" : ""}`}>
      <Link href={href} className={`w-14 shrink-0 sm:w-16 ${line && !ok ? "opacity-50" : ""}`} tabIndex={-1} aria-hidden="true">
        {coverSubject ? <SubjectCover subject={coverSubject} /> : <div className="cover bg-paper-deep" />}
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              {subject ? `Class ${subject.classLevel} · ${subject.code}` : comboClass ? `Class ${comboClass}` : "Practice paper"} · {kind === "subject" ? "Bundle" : kind === "pack" ? `${parsePackId(itemId)?.size ?? ""}-set pack` : kind === "combo" ? "Combo" : "Single set"}
            </p>
            <Link href={href} className="mt-0.5 block font-semibold leading-snug hover:text-gold">
              {line?.title ??
                (subject
                  ? kind === "subject"
                    ? `${subject.name} — all sets`
                    : kind === "pack"
                      ? `${subject.name} — ${packLabel(parsePackId(itemId) ?? { from: 0, to: 0 })}`
                      : `${subject.name} set`
                  : "Loading…")}
            </Link>
            <p className="mt-0.5 text-xs text-muted">{kind === "subject" ? "Every set, Word + PDF with answer keys" : kind === "pack" ? `${parsePackId(itemId)?.size ?? ""} sets, each Word + PDF with answer key` : kind === "combo" ? "Every set of every subject in it, Word + PDF with answer keys" : "Word file + PDF with answer key"}</p>
          </div>
          <div className="shrink-0 text-right">
            {!line ? (
              <span className="inline-block h-5 w-12 animate-pulse rounded bg-paper-deep" />
            ) : ok ? (
              <>
                {line.discountPaise > 0 ? (
                  <>
                    <p className="text-xs text-muted line-through">{formatINR(line.pricePaise)}</p>
                    <p className="font-display text-lg font-semibold">{formatINR(line.finalPaise)}</p>
                  </>
                ) : (
                  <>
                    {line.comparePaise > line.pricePaise && <p className="text-xs text-muted line-through">{formatINR(line.comparePaise)}</p>}
                    <p className="font-display text-lg font-semibold">{formatINR(line.pricePaise)}</p>
                  </>
                )}
              </>
            ) : (
              <span className={`chip ${line.status === "owned" ? "bg-teal-soft text-teal" : "bg-paper-deep text-muted"}`}>
                {line.status === "owned" ? "Owned" : line.status === "covered" ? "In bundle" : "Unavailable"}
              </span>
            )}
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-ink-soft">{line && !ok ? line.note : line?.discountPaise ? `Coupon saves ${formatINR(line.discountPaise)}` : ""}</p>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-red-700"
            onClick={() => removeFromCart([itemKey])}
            disabled={disabled}
          >
            <Icon name="trash" className="h-3.5 w-3.5" /> Remove
          </button>
        </div>
      </div>
    </li>
  );
}

function Skeleton() {
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_360px]" aria-busy="true">
      <div className="card h-48 animate-pulse" />
      <div className="card h-64 animate-pulse" />
    </div>
  );
}

function Empty() {
  return (
    <div className="card mx-auto max-w-xl p-10 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-gold-soft text-gold">
        <Icon name="cart" className="h-7 w-7" />
      </span>
      <h2 className="font-display mt-4 text-2xl font-semibold">Your cart is empty</h2>
      <p className="mt-2 text-sm text-muted">Add single sets or whole subject bundles, then pay for everything at once.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/classes/10" className="btn btn-primary">
          Class 10 papers
        </Link>
        <Link href="/classes/12" className="btn btn-primary">
          Class 12 papers
        </Link>
        <Link href="/favourites" className="btn btn-outline">
          <Icon name="heart" className="h-4 w-4" /> Favourites
        </Link>
      </div>
    </div>
  );
}

function Success({ done }: { done: Done }) {
  return (
    <div className="card mx-auto max-w-xl p-10 text-center" role="status">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-teal-soft text-teal">
        <Icon name="checkCircle" className="h-7 w-7" />
      </span>
      <h2 className="font-display mt-4 text-2xl font-semibold">Payment successful!</h2>
      <p className="mt-2 text-sm text-ink-soft">
        You paid {formatINR(done.total)} for {done.count} {done.count === 1 ? "item" : "items"}. Everything is ready to download in My papers.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/account" className="btn btn-gold">
          <Icon name="download" className="h-4 w-4" /> Open My papers
        </Link>
        <Link href="/papers" className="btn btn-outline">
          Keep shopping
        </Link>
      </div>
    </div>
  );
}
