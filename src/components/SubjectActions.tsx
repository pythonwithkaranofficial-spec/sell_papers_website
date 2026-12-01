"use client";
import Link from "next/link";
import { FILE_KINDS } from "@/lib/catalog";
import type { SetInfo } from "@/lib/data";
import { completionPrice } from "@/lib/packs";
import { SET_COMPARE_PAISE, SETS_PER_SUBJECT, formatINR } from "@/lib/site";
import { BuyButton } from "./BuyButton";
import { AddToCartButton } from "./CartButtons";
import { CouponBox } from "./Coupon";
import { FileBadge } from "./FileBadge";
import { Icon } from "./Icon";
import { useOwnership } from "./Ownership";

/** Buy box actions for the whole-subject bundle (owned → link to My papers). */
export function BundleActions({
  subjectId,
  classLevel,
  priceLabel,
  bundlePricePaise,
  onSale,
  returnTo,
}: {
  subjectId: string;
  classLevel: string;
  priceLabel: string;
  bundlePricePaise: number;
  onSale: boolean;
  returnTo: string;
}) {
  const own = useOwnership();
  if (own.ownsBundle) {
    return (
      <Link href="/account" className="btn btn-outline w-full">
        <Icon name="checkCircle" className="h-4 w-4 text-teal" /> You own this bundle — My papers
      </Link>
    );
  }
  if (!onSale) {
    return (
      <button className="btn btn-outline w-full" disabled>
        Bundle available soon
      </button>
    );
  }
  // Complete-your-bundle: single sets already owned are taken off at the bundle's rate per set.
  const have = Math.min(SETS_PER_SUBJECT - 1, own.papers.size);
  const pay = completionPrice(bundlePricePaise, SETS_PER_SUBJECT, have);
  return (
    <>
      {have > 0 && (
        <p className="mb-3 rounded-xl bg-teal-soft px-3 py-2 text-xs font-medium text-teal">
          You already own {have} {have === 1 ? "set" : "sets"} — complete the bundle for just {formatINR(pay)}{" "}
          <span className="font-normal line-through opacity-70">{formatINR(bundlePricePaise)}</span> (the other {SETS_PER_SUBJECT - have} sets, plus any
          added later).
        </p>
      )}
      <BuyButton
        type="subject"
        subjectId={subjectId}
        label={have > 0 ? `Complete bundle · ${formatINR(pay)}` : priceLabel}
        className="btn btn-gold btn-lg w-full"
        signedIn={own.signedIn !== false}
        returnTo={returnTo}
        pricing={{ kind: "subject", subjectId, classLevel, basePaise: pay }}
      />
      <AddToCartButton item={{ kind: "subject", id: subjectId, subjectId }} className="btn btn-outline mt-2 w-full" />
      <CouponBox className="mt-3" />
    </>
  );
}

/** "You own N sets" shortcut above the set list (only when signed in and owning some). */
export function OwnedSetsLink({ paperIds }: { paperIds: string[] }) {
  const own = useOwnership();
  const n = own.ownsBundle ? paperIds.length : paperIds.filter((id) => own.papers.has(id)).length;
  if (!n) return null;
  return (
    <Link href="/account" className="btn btn-outline">
      <Icon name="download" className="h-4 w-4" /> You own {n} {n === 1 ? "set" : "sets"}
    </Link>
  );
}

/** One set card. The card is pre-built; "Owned" and the download buttons appear once ownership has loaded. */
export function SetCard({ set, returnTo, subjectId, classLevel }: { set: SetInfo; returnTo: string; subjectId: string; classLevel: string }) {
  const own = useOwnership();
  const owned = !!set.paperId && (own.ownsBundle || own.papers.has(set.paperId));
  const kinds = FILE_KINDS.filter((k) => !("optional" in k) || set.files.includes(k.kind));
  return (
    <article className={`card flex flex-col p-5 ${owned ? "ring-2 ring-teal/40" : ""} ${!set.published && !owned ? "!bg-white/70" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={`font-display grid h-11 w-11 place-items-center rounded-xl text-lg font-semibold ${
              owned ? "bg-teal-soft text-teal" : set.published ? "bg-ink text-white" : "bg-paper-deep text-muted"
            }`}
          >
            {set.setNo}
          </span>
          <div>
            <h3 className="font-semibold">{set.title}</h3>
            <p className="text-xs text-muted">Full-length practice paper</p>
          </div>
        </div>
        {owned ? (
          <span className="chip bg-teal-soft text-teal">Owned</span>
        ) : set.published ? (
          <span className="whitespace-nowrap">
            {set.pricePaise < SET_COMPARE_PAISE && <span className="mr-1.5 text-sm font-normal text-muted line-through">{formatINR(SET_COMPARE_PAISE)}</span>}
            <span className="font-display text-xl font-semibold">{formatINR(set.pricePaise)}</span>
          </span>
        ) : (
          <span className="chip bg-paper-deep text-muted">Coming soon</span>
        )}
      </div>
      <ul className="mt-4 flex-1 space-y-2">
        {kinds.map((k) => {
          const has = set.files.includes(k.kind);
          return (
            <li key={k.kind} className="flex items-center gap-3">
              <FileBadge kind={k.kind} small />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{k.label}</p>
                <p className="truncate text-xs text-muted">
                  {has ? `${set.title}.${k.kind === "docx" ? "docx" : "pdf"}` : `${k.format}${set.published ? "" : " · being prepared"}`}
                </p>
              </div>
              {owned && has && set.paperId && (
                <a href={`/api/download?paper=${set.paperId}&kind=${k.kind}`} className="text-sm font-semibold text-teal hover:underline">
                  Download
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-5">
        {owned ? (
          <Link href="/account" className="btn btn-outline w-full text-sm">
            Open in My papers
          </Link>
        ) : set.published && set.paperId ? (
          <div className="grid grid-cols-[1fr_auto] items-start gap-2">
            <BuyButton
              type="paper"
              paperId={set.paperId}
              label={`Buy set ${set.setNo} · ${formatINR(set.pricePaise)}`}
              className="btn btn-primary w-full !px-3 text-sm"
              signedIn={own.signedIn !== false}
              returnTo={returnTo}
              pricing={{ kind: "paper", subjectId, classLevel, basePaise: set.pricePaise }}
            />
            <AddToCartButton item={{ kind: "paper", id: set.paperId, subjectId, setNo: set.setNo }} className="btn btn-outline !px-3 text-sm" compact />
          </div>
        ) : (
          <button className="btn btn-outline w-full text-sm" disabled>
            Coming soon
          </button>
        )}
      </div>
    </article>
  );
}
