"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { subjectById } from "@/lib/catalog";
import type { Combo } from "@/lib/combos";
import { completionPrice, perSet, savingPct } from "@/lib/packs";
import { SETS_PER_SUBJECT, formatINR } from "@/lib/site";
import { BuyButton } from "./BuyButton";
import { AddToCartButton } from "./CartButtons";
import { Icon } from "./Icon";

/** "All Class 10 subjects" style offer: every subject bundle of a class at one price (owned subjects taken off). */
export function ComboBanner({ combo, ready, returnTo, compact = false }: { combo: Combo; ready: boolean; returnTo: string; compact?: boolean }) {
  const [own, setOwn] = useState<{ signedIn: boolean | null; subjects: string[] }>({ signedIn: null, subjects: [] });
  useEffect(() => {
    if (compact) return; // the small link doesn't need ownership
    let alive = true;
    fetch(`/api/owned?subjects=${combo.subjectIds.join(",")}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((o: { signedIn?: boolean; ownsSubjects?: string[] }) => alive && setOwn({ signedIn: !!o.signedIn, subjects: o.ownsSubjects ?? [] }))
      .catch(() => alive && setOwn({ signedIn: null, subjects: [] }));
    return () => {
      alive = false;
    };
  }, [combo.subjectIds, compact]);
  if (!combo.onSale) return null;

  const n = combo.subjectIds.length;
  const have = combo.subjectIds.filter((id) => own.subjects.includes(id)).length;
  const ownsAll = have === n;
  const pay = completionPrice(combo.pricePaise, n, have);
  const save = savingPct(combo.pricePaise, combo.comparePaise);
  const names = combo.subjectIds.map((id) => subjectById(id)?.name).filter(Boolean);

  if (compact) {
    return (
      <Link href={`/classes/${combo.classLevel}#combo`} className="mt-4 flex items-center gap-3 rounded-2xl border border-gold/40 bg-gold-soft px-4 py-3 text-sm hover:border-gold">
        <Icon name="sparkles" className="h-5 w-5 shrink-0 text-gold" />
        <span>
          <strong className="font-semibold">{combo.title}</strong> — all {n} subjects for {formatINR(combo.pricePaise)}
          {combo.comparePaise > combo.pricePaise && <span className="ml-1 text-muted line-through">{formatINR(combo.comparePaise)}</span>}
        </span>
        <Icon name="arrowRight" className="ml-auto h-4 w-4 shrink-0 text-gold" />
      </Link>
    );
  }

  return (
    <section id="combo" className="card mt-10 scroll-mt-24 overflow-hidden">
      <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1fr_340px] lg:items-center">
        <div>
          <p className="eyebrow">Best value · whole class</p>
          <h2 className="font-display mt-2 text-3xl font-semibold">{combo.title}</h2>
          <p className="mt-2 text-sm text-ink-soft">
            Every subject bundle of Class {combo.classLevel} — {n} subjects, {n * SETS_PER_SUBJECT} practice papers, each with the Word paper and the PDF
            with answer key. Sets added later are included.
          </p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {names.map((name) => (
              <li key={name} className="chip border border-line bg-white text-ink-soft">
                {name}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-line bg-paper p-5">
          {ownsAll ? (
            <>
              <span className="chip bg-teal-soft text-teal">You own every subject</span>
              <Link href="/account" className="btn btn-outline mt-4 w-full">
                Open My papers
              </Link>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{have ? "Complete the class" : `All ${n} subjects`}</p>
                {!have && save > 0 && <span className="chip bg-gold-soft text-gold">Save {save}%</span>}
              </div>
              <p className="mt-2 flex items-baseline gap-2">
                <span className="font-display text-4xl font-semibold">{formatINR(pay)}</span>
                <span className="text-lg text-muted line-through">{formatINR(have ? combo.pricePaise : combo.comparePaise)}</span>
              </p>
              <p className="mt-1 text-xs text-muted">
                {have
                  ? `You already own ${have} of these subjects — pay only for the other ${n - have}.`
                  : `Just ${perSet(combo.pricePaise, n * SETS_PER_SUBJECT)} per set · ${formatINR(Math.round(combo.pricePaise / n))} per subject`}
              </p>
              <div className="mt-4">
                {ready ? (
                  <>
                    <BuyButton
                      type="combo"
                      packId={combo.id}
                      label={have ? `Complete · ${formatINR(pay)}` : `Buy all ${n} subjects · ${formatINR(pay)}`}
                      className="btn btn-gold btn-lg w-full"
                      signedIn={own.signedIn !== false}
                      returnTo={returnTo}
                      pricing={{ kind: "subject", subjectId: "", classLevel: combo.classLevel, basePaise: pay }}
                    />
                    <AddToCartButton item={{ kind: "combo", id: combo.id, subjectId: "", subjectIds: combo.subjectIds }} className="btn btn-outline mt-2 w-full" />
                  </>
                ) : (
                  <button className="btn btn-outline w-full" disabled>
                    Available when every subject is ready
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
