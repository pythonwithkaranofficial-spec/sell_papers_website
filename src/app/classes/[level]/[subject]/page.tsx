import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CouponBox, CouponProvider } from "@/components/Coupon";
import { OwnershipProvider } from "@/components/Ownership";
import { ComboBanner } from "@/components/ComboBanner";
import { SetPacks } from "@/components/SetPacks";
import { BundleActions, OwnedSetsLink, SetCard } from "@/components/SubjectActions";
import { FavouriteButton } from "@/components/FavouriteButton";
import { FileBadge } from "@/components/FileBadge";
import { Icon, type IconName } from "@/components/Icon";
import { PaperPreview } from "@/components/PaperPreview";
import { Availability, ProductCard, bundleSaving } from "@/components/ProductCard";
import { SubjectCover } from "@/components/SubjectCover";
import { Faq, PaymentMethods, SectionTitle } from "@/components/Trust";
import { FILE_KINDS, SUBJECTS, classRoman, findSubject, subjectsFor } from "@/lib/catalog";
import { getCatalogSummary, getCombos, getPackPrices, getSubjectDetail } from "@/lib/data";
import { SET_COMPARE_PAISE, BUNDLE_COMPARE_PAISE, formatINR, SETS_PER_SUBJECT, site } from "@/lib/site";

// Pre-built and refreshed every minute (and straight after admin changes), so subject pages open instantly.
// What the visitor owns is loaded in the browser (OwnershipProvider), not here.
export const revalidate = 60;

export function generateStaticParams() {
  return SUBJECTS.map((s) => ({ level: s.classLevel, subject: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ level: string; subject: string }> }): Promise<Metadata> {
  const { level, subject } = await params;
  const s = findSubject(level, subject);
  if (!s) return { title: "Subject" };
  return {
    title: `Class ${level} ${s.name} (${s.code}) Practice Papers ${site.session}`,
    description: `${SETS_PER_SUBJECT} CBSE Class ${level} ${s.name} practice papers for ${site.session} on the official sample paper pattern — Word + PDF with complete answer keys and marking schemes.`,
  };
}

export default async function SubjectPage({ params }: { params: Promise<{ level: string; subject: string }> }) {
  const { level, subject: slug } = await params;
  const subject = findSubject(level, slug);
  if (!subject) notFound();
  const [detail, summary, packPrices, combos] = await Promise.all([getSubjectDetail(subject, null), getCatalogSummary(), getPackPrices(), getCombos()]);
  const classCombo = combos.find((c) => c.onSale && c.subjectIds.includes(subject.id));
  const cheapestPack = packPrices.filter((p) => p.onSale).sort((a, b) => a.pricePaise - b.pricePaise)[0];
  const available = detail.sets.filter((s) => s.published).length;
  const path = `/classes/${level}/${slug}`;
  const hindi = subject.language === "hi" ? "font-[family-name:var(--font-hindi)]" : "";
  const setPrice = Math.min(...detail.sets.map((s) => s.pricePaise));
  const save = bundleSaving(detail.bundlePricePaise);
  const related = subjectsFor(subject.classLevel)
    .filter((s) => s.id !== subject.id)
    .sort((a, b) => Number(b.stream === subject.stream) - Number(a.stream === subject.stream))
    .slice(0, 4);

  const facts: [IconName, string, string][] = [
    ["layers", `${SETS_PER_SUBJECT} sets`, "Full-length papers"],
    ["clock", `${subject.hours} hours`, "Per paper"],
    ["target", `${subject.marks} marks`, "Theory paper"],
    ["file", "Word + PDF", "With answer key"],
  ];

  const faqs = [
    {
      q: `Which syllabus do these ${subject.name} papers follow?`,
      a: `Only the CBSE ${site.session} curriculum for Class ${level} ${subject.name} (${subject.code}). Each paper follows the structure of the latest CBSE Sample Question Paper — same sections, marks and question types.`,
    },
    {
      q: "What is the difference between buying a set and the bundle?",
      a: `A set gives you one full practice paper. The bundle gives you all ${SETS_PER_SUBJECT} sets of ${subject.name}, including any sets added later, for ${formatINR(detail.bundlePricePaise)} — much less than buying them one at a time.`,
    },
    {
      q: "How will I receive the files?",
      a: "Right after payment the files unlock in “My papers”. You can download the Word file and the PDF (question paper + answer key) as often as you like.",
    },
  ];

  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: `Class ${level} ${subject.name} (${subject.code}) Practice Papers ${site.session} — ${SETS_PER_SUBJECT} Sets`,
    description: `${SETS_PER_SUBJECT} CBSE practice papers with answer keys and marking schemes.`,
    brand: { "@type": "Brand", name: site.name },
    category: "Educational digital download",
    offers: {
      "@type": "Offer",
      priceCurrency: "INR",
      price: (detail.bundlePricePaise / 100).toFixed(2),
      availability: available > 0 ? "https://schema.org/InStock" : "https://schema.org/PreOrder",
      url: `${site.url}${path}`,
    },
  };

  return (
    <CouponProvider>
      <OwnershipProvider subjectId={subject.id}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd).replace(/</g, "\\u003c") }}
      />

      {/* ---------------- product hero ---------------- */}
      <section className="border-b border-line bg-gradient-to-b from-white to-paper">
        <div className="mx-auto max-w-6xl px-4 pb-14 pt-8 sm:px-6">
          <nav className="text-sm text-muted">
            <Link href="/" className="hover:text-ink">
              Home
            </Link>{" "}
            /{" "}
            <Link href={`/classes/${level}`} className="hover:text-ink">
              Class {level}
            </Link>{" "}
            / <span className="text-ink">{subject.name}</span>
          </nav>

          <div className="mt-8 grid gap-10 lg:grid-cols-[200px_1fr_320px] lg:items-start xl:grid-cols-[250px_1fr_340px]">
            <div className="mx-auto w-[200px] sm:w-[240px] lg:w-full">
              <SubjectCover subject={subject} />
            </div>

            <div>
              <p className="eyebrow">
                Class {classRoman(subject.classLevel)} · Subject code {subject.code} · Session {site.session}
              </p>
              <h1 className={`font-display balance mt-2 text-3xl font-semibold leading-tight sm:text-[2.5rem] lg:text-[2.2rem] xl:text-[2.6rem] ${hindi}`}>
                {subject.name} Practice Papers
              </h1>
              <p className={`mt-4 max-w-xl leading-relaxed text-ink-soft ${hindi}`}>{subject.blurb}</p>
              <div className="mt-4">
                <FavouriteButton subjectId={subject.id} subjectName={`Class ${level} ${subject.name}`} variant="pill" />
              </div>
              <dl className="mt-6 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
                {facts.map(([icon, v, l]) => (
                  <div key={v} className="rounded-xl border border-line bg-white p-3">
                    <Icon name={icon} className="h-4.5 w-4.5 text-gold" />
                    <dt className="mt-2 text-sm font-semibold">{v}</dt>
                    <dd className="text-xs text-muted">{l}</dd>
                  </div>
                ))}
              </dl>
              <ul className="mt-6 space-y-2 text-sm text-ink-soft">
                {[
                  `Strictly on the CBSE ${site.session} syllabus and sample paper pattern`,
                  "Fresh, original questions — never copied from sample papers",
                  "Complete answer key with value points and step marks",
                ].map((p) => (
                  <li key={p} className="flex items-start gap-2">
                    <Icon name="checkCircle" className="mt-0.5 h-4 w-4 shrink-0 text-teal" /> {p}
                  </li>
                ))}
              </ul>
            </div>

            {/* buy box */}
            <aside id="top-bundle" className="card scroll-mt-24 p-6 lg:sticky lg:top-24">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Complete subject bundle</p>
                {save > 0 && <span className="chip bg-gold-soft text-gold">Save {save}%</span>}
              </div>
              <p className="mt-3 flex items-baseline gap-2">
                <span className="font-display text-4xl font-semibold">{formatINR(detail.bundlePricePaise)}</span>
                {save > 0 && <span className="text-lg text-muted line-through">{formatINR(BUNDLE_COMPARE_PAISE)}</span>}
              </p>
              <p className="mt-1 text-xs text-muted">Inclusive of all taxes · one-time payment</p>
              <Availability ready={available} />
              <ul className="space-y-2 text-sm">
                {[
                  `All ${SETS_PER_SUBJECT} sets of ${subject.name}`,
                  "Word file + PDF with answer key for each",
                  "Sets added later included free",
                  "Lifetime access in My papers",
                ].map((p) => (
                  <li key={p} className="flex items-center gap-2">
                    <Icon name="check" className="h-4 w-4 shrink-0 text-teal" /> {p}
                  </li>
                ))}
              </ul>
              <div className="mt-5">
                {detail.live && available > 0 ? (
                  <BundleActions
                    subjectId={subject.id}
                    classLevel={subject.classLevel}
                    priceLabel={`Buy all ${SETS_PER_SUBJECT} sets · ${formatINR(detail.bundlePricePaise)}`}
                    bundlePricePaise={detail.bundlePricePaise}
                    onSale={detail.bundleOnSale}
                    returnTo={path}
                  />
                ) : (
                  <button className="btn btn-outline w-full" disabled>
                    Bundle available soon
                  </button>
                )}
              </div>
              <Link href="#sets" className="mt-3 block text-center text-sm font-semibold text-ink-soft hover:text-gold">
                Or buy single sets from{" "}
                {setPrice < SET_COMPARE_PAISE && <span className="font-normal text-muted line-through">{formatINR(SET_COMPARE_PAISE)}</span>}{" "}
                {formatINR(setPrice)} ↓
              </Link>
              {detail.live && available > 0 && cheapestPack && (
                <Link href="#packs" className="mt-1.5 block text-center text-sm font-semibold text-gold hover:underline">
                  Or save with {cheapestPack.size}-set packs from {formatINR(cheapestPack.pricePaise)} ↓
                </Link>
              )}
              {detail.live && available > 0 && (
                <a
                  href={`/api/sample?subject=${subject.id}`}
                  target="_blank"
                  rel="noopener"
                  className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-gold/50 bg-gold-soft/60 px-3 py-2 text-sm font-semibold text-gold hover:bg-gold-soft"
                >
                  <Icon name="file" className="h-4 w-4" /> See a free sample (2 pages)
                </a>
              )}
              <div className="mt-5 space-y-2 border-t border-line pt-4 text-xs text-muted">
                <p className="flex items-center gap-2">
                  <Icon name="bolt" className="h-4 w-4 text-gold" /> Instant download after payment
                </p>
                <p className="flex items-center gap-2">
                  <Icon name="refresh" className="h-4 w-4 text-gold" />
                  <span>
                    <strong className="font-semibold text-ink-soft">All sales are final</strong> — no refunds after successful payment (
                    <Link href="/refund-policy" className="underline underline-offset-2 hover:text-ink">
                      policy
                    </Link>
                    )
                  </span>
                </p>
              </div>
              <PaymentMethods className="mt-4 [&_li]:text-[10px]" />
            </aside>
          </div>
        </div>
      </section>

      {/* ---------------- set packs ---------------- */}
      {detail.live && available > 0 && (
        <SetPacks
          subjectId={subject.id}
          classLevel={subject.classLevel}
          subjectName={subject.name}
          sets={detail.sets.map((s) => ({ setNo: s.setNo, paperId: s.paperId, published: s.published }))}
          prices={packPrices}
          setPricePaise={setPrice}
          setComparePaise={SET_COMPARE_PAISE}
          bundlePricePaise={detail.bundlePricePaise}
          bundleComparePaise={BUNDLE_COMPARE_PAISE}
          returnTo={path}
        />
      )}

      {classCombo && (
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <ComboBanner combo={classCombo} ready returnTo={path} compact />
        </div>
      )}

      {/* ---------------- sets ---------------- */}
      <section id="sets" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionTitle
            kicker={available > 0 ? `${available} of ${SETS_PER_SUBJECT} sets available` : "Sets are being prepared"}
            title="Choose individual sets"
            text="Each set includes the question paper (Word) and the question paper with its answer key (PDF). Digital product — all sales are final, so please check the set number before you pay."
          />
          <CouponBox />
          <OwnedSetsLink paperIds={detail.sets.flatMap((s) => (s.paperId ? [s.paperId] : []))} />
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {detail.sets.map((set) => (
            <SetCard key={set.setNo} set={set} returnTo={path} subjectId={subject.id} classLevel={subject.classLevel} />
          ))}
        </div>
      </section>

      {/* ---------------- look inside ---------------- */}
      <section className="mt-20 border-y border-line bg-white">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-4 py-16 sm:px-6 lg:grid-cols-2">
          <PaperPreview subject={subject} />
          <div>
            <SectionTitle
              kicker="What a set looks like"
              title={`Board-style ${subject.name} papers, fully solved`}
              text={`Every ${subject.name} set has the same layout as the CBSE ${site.session} sample paper: general instructions, section-wise questions with internal choices, and a ${subject.marks}-mark, ${subject.hours}-hour paper.`}
            />
            <ul className="mt-6 space-y-3">
              {FILE_KINDS.filter((k) => !("optional" in k)).map((k) => (
                <li key={k.kind} className="flex items-center gap-4 rounded-xl border border-line bg-paper p-4">
                  <FileBadge kind={k.kind} />
                  <div>
                    <p className="font-semibold">{k.label}</p>
                    <p className="text-sm text-muted">
                      {k.kind === "docx" ? "Editable Word file — print it or adapt it for tests" : "Print-ready PDF with the complete marking scheme"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            {detail.live && available > 0 && (
              <a href={`/api/sample?subject=${subject.id}`} target="_blank" rel="noopener" className="btn btn-outline mt-6">
                <Icon name="file" className="h-4 w-4" /> Open a free 2-page sample
              </a>
            )}
          </div>
        </div>
      </section>

      {/* ---------------- faq + related ---------------- */}
      <section className="mx-auto max-w-3xl px-4 pt-20 sm:px-6">
        <SectionTitle kicker="Good to know" title={`About these ${subject.name} papers`} center />
        <div className="mt-8">
          <Faq items={faqs} />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pt-20 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionTitle kicker={`More for Class ${level}`} title="Students also prepare with" />
          <Link href={`/classes/${level}`} className="btn btn-outline">
            All Class {level} subjects <Icon name="arrowRight" className="h-4 w-4" />
          </Link>
        </div>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {related.map((s) => (
            <ProductCard key={s.id} subject={s} summary={summary[s.id]} />
          ))}
        </div>
      </section>
      </OwnershipProvider>
    </CouponProvider>
  );
}

