"use client";
import Link from "next/link";
import { useState } from "react";
import { PACK_SIZES, completionPrice, packId, packLabel, packsOfSize, perSet, savingPct, type PackPrice, type PackSize } from "@/lib/packs";
import { SETS_PER_SUBJECT, formatINR } from "@/lib/site";
import { BuyButton } from "./BuyButton";
import { AddToCartButton } from "./CartButtons";
import { Icon } from "./Icon";
import { useOwnership } from "./Ownership";

type SetLite = { setNo: number; paperId: string | null; published: boolean };

/** "Save more with set packs": 5 / 10 / 15 consecutive sets at a lower price per set, plus the value ladder. */
export function SetPacks({
  subjectId,
  classLevel,
  subjectName,
  sets,
  prices,
  setPricePaise,
  setComparePaise,
  bundlePricePaise,
  bundleComparePaise,
  returnTo,
}: {
  subjectId: string;
  classLevel: string;
  subjectName: string;
  sets: SetLite[];
  prices: PackPrice[];
  setPricePaise: number;
  setComparePaise: number;
  bundlePricePaise: number;
  bundleComparePaise: number;
  returnTo: string;
}) {
  const own = useOwnership();
  const onSale = prices.filter((p) => p.onSale && (PACK_SIZES as readonly number[]).includes(p.size));
  const [size, setSize] = useState<PackSize>((onSale.find((p) => p.size === 10) ?? onSale[0])?.size ?? 5);
  if (!onSale.length) return null;
  const price = onSale.find((p) => p.size === size) ?? onSale[0];
  const bySet = new Map(sets.map((s) => [s.setNo, s]));

  const ladder = [
    { label: "1 set", price: setPricePaise, sets: 1 },
    ...onSale.map((p) => ({ label: `${p.size} sets`, price: p.pricePaise, sets: p.size })),
    { label: `All ${SETS_PER_SUBJECT}`, price: bundlePricePaise, sets: SETS_PER_SUBJECT },
  ];

  return (
    <section id="packs" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-16 sm:px-6">
      <p className="eyebrow">Save more with set packs</p>
      <h2 className="font-display mt-2 text-3xl font-semibold">Buy {subjectName} sets in packs</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
        The more sets you take together, the less each one costs. Every pack unlocks its sets in My papers — each with the Word paper and the PDF
        with answer key.
      </p>

      {/* value ladder: price per set falls as the pack grows */}
      <div className="mt-6 grid grid-cols-3 gap-2 sm:grid-cols-5">
        {ladder.map((l, i) => {
          const best = i === ladder.length - 1;
          return (
            <div key={l.label} className={`rounded-xl border p-3 text-center ${best ? "border-gold bg-gold-soft" : "border-line bg-white"}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{l.label}</p>
              <p className="font-display mt-1 text-lg font-semibold">{perSet(l.price, l.sets)}</p>
              <p className="text-[11px] text-muted">per set</p>
              {best && <p className="mt-1 text-[11px] font-bold text-gold">Best value</p>}
            </div>
          );
        })}
      </div>

      {/* pack size tabs */}
      <div className="mt-8 flex flex-wrap gap-2" role="tablist" aria-label="Pack size">
        {onSale.map((p) => (
          <button
            key={p.size}
            type="button"
            role="tab"
            aria-selected={p.size === size}
            onClick={() => setSize(p.size)}
            className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
              p.size === size ? "border-ink bg-ink text-white" : "border-line bg-white text-ink-soft hover:border-ink"
            }`}
          >
            {p.size}-set packs · {formatINR(p.pricePaise)}
          </button>
        ))}
        <Link href="#top-bundle" className="rounded-full border border-gold/50 bg-gold-soft px-4 py-2 text-sm font-semibold text-gold hover:border-gold">
          All {SETS_PER_SUBJECT} sets · {formatINR(bundlePricePaise)}
        </Link>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {packsOfSize(subjectId, price.size).map((ref) => {
          const id = packId(subjectId, ref.from, ref.to);
          const members = Array.from({ length: ref.size }, (_, i) => bySet.get(ref.from + i));
          const ready = members.every((s) => s?.published && s.paperId);
          const ownedSets = members.filter((s) => s?.paperId && own.papers.has(s.paperId)).map((s) => s!.setNo);
          const ownsAll = own.ownsBundle || (ready && ownedSets.length === ref.size);
          const save = savingPct(price.pricePaise, price.comparePaise);
          // Complete-this-pack: pay only for the sets not owned yet, at the pack's rate.
          const partial = !ownsAll && ready && ownedSets.length > 0;
          const payPaise = partial ? completionPrice(price.pricePaise, ref.size, ownedSets.length) : price.pricePaise;
          const left = ref.size - ownedSets.length;
          return (
            <article key={id} className={`card flex flex-col p-5 ${ownsAll ? "ring-2 ring-teal/40" : ""} ${!ready && !ownsAll ? "!bg-white/70" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{ref.size}-set pack</p>
                  <h3 className="font-display mt-0.5 text-xl font-semibold">{packLabel(ref)}</h3>
                </div>
                {ownsAll ? (
                  <span className="chip bg-teal-soft text-teal">Owned</span>
                ) : partial ? (
                  <span className="chip bg-teal-soft text-teal">You own {ownedSets.length}</span>
                ) : save > 0 && ready ? (
                  <span className="chip bg-gold-soft text-gold">Save {save}%</span>
                ) : null}
              </div>
              <ul className="mt-3 space-y-1.5 text-sm text-ink-soft">
                <li className="flex items-center gap-2"><Icon name="layers" className="h-4 w-4 text-gold" /> {ref.size} full-length practice papers</li>
                <li className="flex items-center gap-2"><Icon name="file" className="h-4 w-4 text-gold" /> Word + PDF with answer key, each</li>
              </ul>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="font-display text-3xl font-semibold">{formatINR(payPaise)}</span>
                {partial ? (
                  <span className="text-muted line-through">{formatINR(price.pricePaise)}</span>
                ) : (
                  price.comparePaise > price.pricePaise && <span className="text-muted line-through">{formatINR(price.comparePaise)}</span>
                )}
              </div>
              {partial ? (
                <p className="text-xs font-medium text-teal">
                  You own Set {ownedSets.join(", ")} — complete the pack for the other {left} {left === 1 ? "set" : "sets"}.
                </p>
              ) : (
                <p className="text-xs text-muted">
                  Just {perSet(price.pricePaise, ref.size)} per set{" "}
                  {setComparePaise > 0 && <span className="line-through">{formatINR(setComparePaise)}</span>}
                </p>
              )}
              <div className="mt-4 flex-1" />
              {ownsAll ? (
                <Link href="/account" className="btn btn-outline w-full text-sm">
                  Open in My papers
                </Link>
              ) : !ready ? (
                <button className="btn btn-outline w-full text-sm" disabled>
                  Coming soon
                </button>
              ) : (
                <div className="grid grid-cols-[1fr_auto] items-start gap-2">
                  <BuyButton
                    type="pack"
                    packId={id}
                    subjectId={subjectId}
                    label={partial ? `Complete pack · ${formatINR(payPaise)}` : `Buy ${packLabel(ref)} · ${formatINR(price.pricePaise)}`}
                    className="btn btn-primary w-full !px-3 text-sm"
                    signedIn={own.signedIn !== false}
                    returnTo={returnTo}
                    pricing={{ kind: "subject", subjectId, classLevel, basePaise: payPaise }}
                  />
                  <AddToCartButton item={{ kind: "pack", id, subjectId }} className="btn btn-outline !px-3 text-sm" compact />
                </div>
              )}
            </article>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted">
        Want everything? The full {SETS_PER_SUBJECT}-set bundle is {formatINR(bundlePricePaise)}
        {bundleComparePaise > bundlePricePaise && <> (instead of <span className="line-through">{formatINR(bundleComparePaise)}</span>)</>} — the
        lowest price per set.
      </p>
    </section>
  );
}
