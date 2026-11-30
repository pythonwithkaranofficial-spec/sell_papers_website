"use client";
import { useEffect, useState } from "react";
import { whatsappLink } from "@/lib/site";
import { Icon, type IconName } from "./Icon";

type Reason = "payment_failed" | "see_sample" | "price" | "later" | "help";
const OPTIONS: { key: Reason; icon: IconName; label: string }[] = [
  { key: "payment_failed", icon: "lock", label: "Payment failed / my UPI app didn't work" },
  { key: "see_sample", icon: "file", label: "I want to see a free sample first" },
  { key: "price", icon: "tag", label: "The price is a bit high for me" },
  { key: "later", icon: "clock", label: "I'll buy it later" },
  { key: "help", icon: "headset", label: "Something else / I need help" },
];

const ASKED = "cbse-exit-asked";
/** Ask at most once per visit, so buyers are never pestered. */
export function shouldAskExitSurvey() {
  try {
    return !sessionStorage.getItem(ASKED);
  } catch {
    return false;
  }
}

/**
 * Optional "what happened?" card after a buyer closes the payment window without paying.
 * Every answer also offers a helpful next step. Saving the answer can never break anything.
 */
export function ExitSurvey({
  orderId,
  itemLabel,
  sampleSubjectId,
  onRetry,
  onSaveForLater,
  onClose,
}: {
  orderId: string;
  itemLabel: string;
  sampleSubjectId?: string;
  onRetry: () => void;
  onSaveForLater?: () => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Reason | null>(null);
  useEffect(() => {
    try {
      sessionStorage.setItem(ASKED, "1");
    } catch {}
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  function choose(r: Reason) {
    setPicked(r);
    void fetch("/api/checkout/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId, reason: r }),
    }).catch(() => {});
  }

  const wa = whatsappLink(`Hi! I tried to buy "${itemLabel}" but couldn't complete the payment. Can you help?`);
  const btn = "btn w-full !justify-center text-sm";

  return (
    <div className="fixed inset-0 z-[70] grid place-items-end bg-black/45 p-3 backdrop-blur-[2px] sm:place-items-center" role="dialog" aria-modal="true" aria-labelledby="exit-title" onClick={onClose}>
      <div className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Payment not completed</p>
            <h2 id="exit-title" className="font-display mt-1 text-xl font-semibold">
              {picked ? "Thanks! Here's what may help" : "What happened? (optional)"}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line hover:border-ink" aria-label="Close">
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-xs text-muted">No money was taken for this attempt.</p>

        {!picked ? (
          <ul className="mt-4 space-y-2">
            {OPTIONS.map((o) => (
              <li key={o.key}>
                <button
                  type="button"
                  onClick={() => choose(o.key)}
                  className="flex w-full items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 text-left text-sm font-medium transition hover:border-gold hover:bg-gold-soft"
                >
                  <Icon name={o.icon} className="h-4.5 w-4.5 shrink-0 text-gold" /> {o.label}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-4 space-y-3 text-sm text-ink-soft">
            {picked === "payment_failed" && (
              <>
                <p>
                  UPI apps (Google Pay, PhonePe, Paytm) usually work best. If money was deducted but your papers didn&apos;t unlock, they unlock automatically
                  within minutes once the payment confirms — or your bank refunds it within 5–7 working days.
                </p>
                <button type="button" className={`${btn} btn-gold`} onClick={onRetry}>
                  Try paying again
                </button>
                <a className={`${btn} btn-outline`} href={wa} target="_blank" rel="noopener noreferrer">
                  Chat with us on WhatsApp
                </a>
              </>
            )}
            {picked === "see_sample" && (
              <>
                <p>Open the first 2 pages of a real paper — free, no sign-in needed.</p>
                <a className={`${btn} btn-gold`} href={sampleSubjectId ? `/api/sample?subject=${sampleSubjectId}` : "/papers"} target="_blank" rel="noopener">
                  See the free sample
                </a>
              </>
            )}
            {picked === "price" && (
              <>
                <p>
                  Try coupon <strong className="font-semibold text-ink">JAIHO20</strong> for 20% off — a single set then costs just ₹24. Or pick one set instead of
                  the whole bundle.
                </p>
                <button type="button" className={`${btn} btn-gold`} onClick={onRetry}>
                  Okay, try again
                </button>
              </>
            )}
            {picked === "later" && (
              <>
                <p>No problem — save it so it&apos;s ready when you are.</p>
                {onSaveForLater ? (
                  <button type="button" className={`${btn} btn-gold`} onClick={onSaveForLater}>
                    Save in my cart
                  </button>
                ) : (
                  <p className="font-medium text-ink">Your cart is saved on this device.</p>
                )}
              </>
            )}
            {picked === "help" && (
              <>
                <p>Tell us what went wrong — we usually reply quickly.</p>
                <a className={`${btn} btn-gold`} href={wa} target="_blank" rel="noopener noreferrer">
                  Chat with us on WhatsApp
                </a>
              </>
            )}
            <button type="button" className="w-full text-center text-xs font-semibold text-muted underline underline-offset-2 hover:text-ink" onClick={onClose}>
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
