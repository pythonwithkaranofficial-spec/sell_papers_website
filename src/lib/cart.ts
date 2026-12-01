import "server-only";
import { setTitle, subjectById } from "./catalog";
import { applyCouponToCart } from "./coupons";
import { DEFAULT_COMBOS, type Combo } from "./combos";
import { cartKey, type CartItem, type CartLine, type CartQuote } from "./cart-shared";
import { DEFAULT_PACK_PRICES, completionPrice, packLabel, parsePackId, within, type PackPrice, type PackRef } from "./packs";
import { BUNDLE_COMPARE_PAISE, SET_COMPARE_PAISE, SETS_PER_SUBJECT } from "./site";
import { createAdminClient } from "./supabase/server";

type AdminClient = ReturnType<typeof createAdminClient>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PaperRow = { id: string; subject_id: string; set_no: number; price_paise: number; is_published: boolean; paper_files: unknown[] | null };
type SubjectRow = { id: string; name: string; class_level: string; bundle_price_paise: number; is_bundle_on_sale: boolean };
type OwnedRow = { paper_id: string | null; subject_id: string | null; papers: { subject_id: string } | null };

/** What a cart line turns into at checkout: the papers or subjects it unlocks, and the pack/combo it came from. */
export type Expansion = { papers?: string[]; subjects?: string[]; group?: string };

/** Current pack prices from the database (defaults if the pack_prices table isn't there yet). */
export async function loadPackPrices(admin: AdminClient): Promise<PackPrice[]> {
  const { data, error } = await admin.from("pack_prices").select("size,price_paise,compare_paise,is_on_sale");
  if (error) return DEFAULT_PACK_PRICES;
  return DEFAULT_PACK_PRICES.map((d) => {
    const r = (data ?? []).find((x) => x.size === d.size);
    return r ? { size: d.size, pricePaise: r.price_paise as number, comparePaise: r.compare_paise as number, onSale: Boolean(r.is_on_sale) } : d;
  });
}

/** Current combos from the database (defaults if the combos table isn't there yet). */
export async function loadCombos(admin: AdminClient): Promise<Combo[]> {
  const { data, error } = await admin.from("combos").select("id,title,class_level,subject_ids,price_paise,compare_paise,is_on_sale");
  if (error) return DEFAULT_COMBOS;
  return (data ?? []).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    classLevel: r.class_level as "10" | "12",
    subjectIds: ((r.subject_ids as string[] | null) ?? []).filter((id) => subjectById(id)),
    pricePaise: r.price_paise as number,
    comparePaise: r.compare_paise as number,
    onSale: Boolean(r.is_on_sale),
  }));
}

/**
 * Prices a cart from the database (never from the browser) and marks lines that can't be bought: already owned,
 * not on sale, or already included in something bigger in the cart (combo > bundle > bigger pack > set).
 * Partly owned packs, bundles and combos are offered at a "complete it" price: only the part not owned, at the same rate.
 * The coupon (if any) is applied to the lines that can be bought.
 */
export async function priceCart(admin: AdminClient, items: CartItem[], userId: string | null, couponCode?: string | null) {
  const paperIds = items.filter((i) => i.kind === "paper" && UUID.test(i.id)).map((i) => i.id);
  const bundleIds = items.filter((i) => i.kind === "subject" && subjectById(i.id)).map((i) => i.id);
  const packs = new Map<string, PackRef>();
  for (const i of items) if (i.kind === "pack") { const p = parsePackId(i.id); if (p && subjectById(p.subjectId)) packs.set(i.id, p); }
  const comboIds = items.filter((i) => i.kind === "combo").map((i) => i.id);

  const [papersRes, ownedRes, packPrices, allCombos] = await Promise.all([
    paperIds.length
      ? admin.from("papers").select("id,subject_id,set_no,price_paise,is_published,paper_files(kind)").in("id", paperIds)
      : Promise.resolve({ data: [] as PaperRow[], error: null }),
    userId
      ? admin.from("purchases").select("paper_id,subject_id,papers(subject_id)").eq("user_id", userId)
      : Promise.resolve({ data: [] as OwnedRow[], error: null }),
    packs.size ? loadPackPrices(admin) : Promise.resolve(DEFAULT_PACK_PRICES),
    comboIds.length ? loadCombos(admin) : Promise.resolve([] as Combo[]),
  ]);
  if (papersRes.error || ownedRes.error) throw new Error("Could not load your cart. Please try again.");
  const papers = new Map(((papersRes.data ?? []) as PaperRow[]).map((p) => [p.id, p]));
  const combos = new Map(allCombos.filter((c) => comboIds.includes(c.id)).map((c) => [c.id, c]));

  // Subjects whose details or sets we need: bundles, packs and every subject inside a combo.
  const comboSubjects = [...combos.values()].flatMap((c) => c.subjectIds);
  const needSubjects = [...new Set([...bundleIds, ...comboSubjects])];
  const needSets = [...new Set([...needSubjects, ...[...packs.values()].map((p) => p.subjectId)])];
  const [subjectsRes, setsRes] = await Promise.all([
    needSubjects.length
      ? admin.from("subjects").select("id,name,class_level,bundle_price_paise,is_bundle_on_sale").in("id", needSubjects)
      : Promise.resolve({ data: [] as SubjectRow[], error: null }),
    needSets.length
      ? admin.from("papers").select("id,subject_id,set_no,price_paise,is_published,paper_files(kind)").in("subject_id", needSets)
      : Promise.resolve({ data: [] as PaperRow[], error: null }),
  ]);
  if (subjectsRes.error || setsRes.error) throw new Error("Could not load your cart. Please try again.");
  const subjects = new Map(((subjectsRes.data ?? []) as SubjectRow[]).map((s) => [s.id, s]));
  const allSets = (setsRes.data ?? []) as PaperRow[];
  const bySubjectSet = new Map(allSets.map((p) => [`${p.subject_id}|${p.set_no}`, p]));
  const readySets = new Map<string, number>();
  for (const p of allSets) if (p.is_published && p.paper_files?.length) readySets.set(p.subject_id, (readySets.get(p.subject_id) ?? 0) + 1);

  const owned = (ownedRes.data ?? []) as OwnedRow[];
  const ownsSubject = new Set(owned.map((o) => o.subject_id).filter((x): x is string => !!x));
  const ownsPaper = new Set(owned.map((o) => o.paper_id).filter((x): x is string => !!x));
  const ownedSetsIn = new Map<string, number>(); // single sets owned per subject
  for (const o of owned) if (o.paper_id && o.papers?.subject_id) ownedSetsIn.set(o.papers.subject_id, (ownedSetsIn.get(o.papers.subject_id) ?? 0) + 1);

  const bundleInCart = new Set(bundleIds);
  const packList = [...packs.entries()];
  const inCombo = (subjectId: string) => [...combos.values()].find((c) => c.subjectIds.includes(subjectId));
  const expand = new Map<string, Expansion>();

  const lines: CartLine[] = items.map((item): CartLine => {
    const key = cartKey(item);

    // ---------------------------------------------------------------- combo (several subject bundles)
    if (item.kind === "combo") {
      const c = combos.get(item.id);
      const base = {
        key, kind: "combo" as const, id: item.id, subjectId: "", classLevel: c?.classLevel ?? "", subjectName: c?.title ?? "Combo", slug: "",
        setNo: null, title: c ? `${c.title} — ${c.subjectIds.length} subject bundles` : "Combo",
        pricePaise: c?.pricePaise ?? 0, comparePaise: Math.max(c?.comparePaise ?? 0, c?.pricePaise ?? 0), discountPaise: 0, setCount: c?.subjectIds.length ?? 0,
      };
      if (!c || !c.onSale || !c.subjectIds.length) return { ...base, finalPaise: 0, status: "unavailable", note: "This combo is not on sale right now." };
      if (c.subjectIds.some((sid) => !subjects.get(sid)?.is_bundle_on_sale || !readySets.get(sid)))
        return { ...base, finalPaise: 0, status: "unavailable", note: "Some subjects in this combo are not available yet." };
      const have = c.subjectIds.filter((sid) => ownsSubject.has(sid));
      if (have.length === c.subjectIds.length) return { ...base, finalPaise: 0, status: "owned", note: "You already own every subject in this combo." };
      const price = completionPrice(c.pricePaise, c.subjectIds.length, have.length);
      expand.set(key, { subjects: c.subjectIds.filter((sid) => !ownsSubject.has(sid)), group: c.id });
      return {
        ...base, pricePaise: price, finalPaise: price, status: "ok", ownedCount: have.length,
        note: have.length ? `You already own ${have.length} of these subjects — you pay only for the other ${c.subjectIds.length - have.length}.` : null,
      };
    }

    // ---------------------------------------------------------------- subject bundle (30 sets)
    if (item.kind === "subject") {
      const s = subjects.get(item.id);
      const info = subjectById(item.id);
      const full = s?.bundle_price_paise ?? 0;
      const base = {
        key, kind: "subject" as const, id: item.id, subjectId: item.id, classLevel: info?.classLevel ?? "", subjectName: info?.name ?? "Subject",
        slug: info?.slug ?? "", setNo: null, title: info ? `${info.name} — all ${SETS_PER_SUBJECT} sets` : "Subject bundle",
        pricePaise: full, comparePaise: Math.max(BUNDLE_COMPARE_PAISE, full), discountPaise: 0,
      };
      if (!s || !info || !s.is_bundle_on_sale || !readySets.get(item.id))
        return { ...base, finalPaise: 0, status: "unavailable", note: "This bundle is not on sale right now." };
      if (ownsSubject.has(item.id)) return { ...base, finalPaise: 0, status: "owned", note: "You already own this bundle." };
      const combo = inCombo(item.id);
      if (combo) return { ...base, finalPaise: 0, status: "covered", note: `Already included in "${combo.title}" in your cart.` };
      const have = Math.min(SETS_PER_SUBJECT - 1, ownedSetsIn.get(item.id) ?? 0);
      const price = completionPrice(full, SETS_PER_SUBJECT, have);
      expand.set(key, { subjects: [item.id] });
      return {
        ...base, pricePaise: price, finalPaise: price, status: "ok", ownedCount: have,
        note: have ? `You already own ${have} ${have === 1 ? "set" : "sets"} — complete the bundle for the other ${SETS_PER_SUBJECT - have} (plus any sets added later).` : null,
      };
    }

    // ---------------------------------------------------------------- set pack (5 / 10 / 15 sets)
    if (item.kind === "pack") {
      const ref = packs.get(item.id);
      const info = ref ? subjectById(ref.subjectId) : undefined;
      const pp = packPrices.find((x) => x.size === ref?.size);
      const base = {
        key, kind: "pack" as const, id: item.id, subjectId: ref?.subjectId ?? "", classLevel: info?.classLevel ?? "", subjectName: info?.name ?? "Subject",
        slug: info?.slug ?? "", setNo: null, title: info && ref ? `${info.name} — ${packLabel(ref)} (${ref.size}-set pack)` : "Set pack",
        pricePaise: pp?.pricePaise ?? 0, comparePaise: Math.max(pp?.comparePaise ?? 0, pp?.pricePaise ?? 0), discountPaise: 0, setCount: ref?.size ?? 0,
      };
      if (!ref || !info || !pp || !pp.onSale) return { ...base, finalPaise: 0, status: "unavailable", note: "This pack is not on sale right now." };
      const sets: PaperRow[] = [];
      for (let n = ref.from; n <= ref.to; n++) { const s = bySubjectSet.get(`${ref.subjectId}|${n}`); if (s) sets.push(s); }
      if (sets.length !== ref.size || sets.some((s) => !s.is_published || !s.paper_files?.length))
        return { ...base, finalPaise: 0, status: "unavailable", note: "Some sets of this pack are not available yet." };
      if (ownsSubject.has(ref.subjectId)) return { ...base, finalPaise: 0, status: "owned", note: "You already own this subject's bundle." };
      const mine = sets.filter((s) => ownsPaper.has(s.id));
      if (mine.length === sets.length) return { ...base, finalPaise: 0, status: "owned", note: "You already own every set in this pack." };
      const combo = inCombo(ref.subjectId);
      if (combo) return { ...base, finalPaise: 0, status: "covered", note: `Already included in "${combo.title}" in your cart.` };
      if (bundleInCart.has(ref.subjectId))
        return { ...base, finalPaise: 0, status: "covered", note: `Already included in the ${info.name} bundle in your cart.` };
      const bigger = packList.find(([id, o]) => id !== item.id && o.subjectId === ref.subjectId && o.size > ref.size && within(ref, o));
      if (bigger) return { ...base, finalPaise: 0, status: "covered", note: `Already included in the ${packLabel(bigger[1])} pack in your cart.` };
      const price = completionPrice(pp.pricePaise, ref.size, mine.length);
      expand.set(key, { papers: sets.filter((s) => !ownsPaper.has(s.id)).map((s) => s.id), group: item.id });
      return {
        ...base, pricePaise: price, finalPaise: price, status: "ok", ownedCount: mine.length,
        note: mine.length
          ? `You already own Set ${mine.map((s) => s.set_no).join(", ")} — complete the pack for the other ${ref.size - mine.length} ${ref.size - mine.length === 1 ? "set" : "sets"}.`
          : null,
      };
    }

    // ---------------------------------------------------------------- single set
    const p = papers.get(item.id);
    const info = p ? subjectById(p.subject_id) : undefined;
    const price = p?.price_paise ?? 0;
    const base = {
      key, kind: "paper" as const, id: item.id, subjectId: p?.subject_id ?? "", classLevel: info?.classLevel ?? "", subjectName: info?.name ?? "Practice set",
      slug: info?.slug ?? "", setNo: p?.set_no ?? null, title: info && p ? setTitle(info, p.set_no) : "Practice set",
      pricePaise: price, comparePaise: Math.max(SET_COMPARE_PAISE, price), discountPaise: 0,
    };
    if (!p || !info || !p.is_published || !p.paper_files?.length)
      return { ...base, finalPaise: 0, status: "unavailable", note: "This set is not on sale right now." };
    if (ownsPaper.has(p.id) || ownsSubject.has(p.subject_id)) return { ...base, finalPaise: 0, status: "owned", note: "You already own this set." };
    const combo = inCombo(p.subject_id);
    if (combo) return { ...base, finalPaise: 0, status: "covered", note: `Already included in "${combo.title}" in your cart.` };
    if (bundleInCart.has(p.subject_id))
      return { ...base, finalPaise: 0, status: "covered", note: `Already included in the ${info.name} bundle in your cart.` };
    const inPack = packList.find(([, o]) => o.subjectId === p.subject_id && p.set_no >= o.from && p.set_no <= o.to);
    if (inPack) return { ...base, finalPaise: 0, status: "covered", note: `Already included in the ${packLabel(inPack[1])} pack in your cart.` };
    expand.set(key, { papers: [p.id] });
    return { ...base, finalPaise: price, status: "ok", note: null };
  });

  const buyable = lines.filter((l) => l.status === "ok");
  let coupon: CartQuote["coupon"] = null;
  let couponError: string | null = null;
  let couponId: string | null = null;
  if (couponCode && buyable.length) {
    const c = await applyCouponToCart(
      admin,
      couponCode,
      userId,
      // packs, bundles and combos follow the coupon's "bundles" rules (several sets sold together)
      buyable.map((l) => ({ key: l.key, kind: l.kind === "paper" ? ("paper" as const) : ("subject" as const), subjectId: l.subjectId, classLevel: l.classLevel, basePaise: l.pricePaise })),
    );
    if (c.ok) {
      coupon = { code: c.coupon.code, summary: c.summary };
      couponId = c.coupon.id;
      for (const l of buyable) {
        l.discountPaise = c.discounts.get(l.key) ?? 0;
        l.finalPaise = l.pricePaise - l.discountPaise;
      }
    } else couponError = c.error;
  }
  const sum = (f: (l: CartLine) => number) => buyable.reduce((n, l) => n + f(l), 0);
  const quote: CartQuote = {
    lines,
    subtotalPaise: sum((l) => l.pricePaise),
    comparePaise: sum((l) => l.comparePaise),
    discountPaise: sum((l) => l.discountPaise),
    totalPaise: sum((l) => l.finalPaise),
    coupon,
    couponError,
    signedIn: !!userId,
  };
  return { quote, couponId, expand };
}
