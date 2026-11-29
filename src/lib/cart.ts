import "server-only";
import { setTitle, subjectById } from "./catalog";
import { applyCouponToCart } from "./coupons";
import { cartKey, type CartItem, type CartLine, type CartQuote } from "./cart-shared";
import { BUNDLE_COMPARE_PAISE, SET_COMPARE_PAISE, SETS_PER_SUBJECT } from "./site";
import { createAdminClient } from "./supabase/server";

type AdminClient = ReturnType<typeof createAdminClient>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PaperRow = { id: string; subject_id: string; set_no: number; price_paise: number; is_published: boolean; paper_files: unknown[] | null };
type SubjectRow = { id: string; name: string; class_level: string; bundle_price_paise: number; is_bundle_on_sale: boolean };
type Owned = { paper_id: string | null; subject_id: string | null };

/**
 * Prices a cart from the database (never from the browser) and marks lines that can't be bought:
 * already owned, not on sale, or a single set whose whole bundle is also in the cart.
 * The coupon (if any) is applied to the lines that can be bought.
 */
export async function priceCart(admin: AdminClient, items: CartItem[], userId: string | null, couponCode?: string | null) {
  const paperIds = items.filter((i) => i.kind === "paper" && UUID.test(i.id)).map((i) => i.id);
  const bundleIds = items.filter((i) => i.kind === "subject" && subjectById(i.id)).map((i) => i.id);

  const [papersRes, ownedRes] = await Promise.all([
    paperIds.length
      ? admin.from("papers").select("id,subject_id,set_no,price_paise,is_published,paper_files(kind)").in("id", paperIds)
      : Promise.resolve({ data: [] as PaperRow[], error: null }),
    userId ? admin.from("purchases").select("paper_id,subject_id").eq("user_id", userId) : Promise.resolve({ data: [] as Owned[], error: null }),
  ]);
  if (papersRes.error || ownedRes.error) throw new Error("Could not load your cart. Please try again.");
  const papers = new Map(((papersRes.data ?? []) as PaperRow[]).map((p) => [p.id, p]));

  const [subjectsRes, publishedRes] = await Promise.all([
    bundleIds.length
      ? admin.from("subjects").select("id,name,class_level,bundle_price_paise,is_bundle_on_sale").in("id", bundleIds)
      : Promise.resolve({ data: [] as SubjectRow[], error: null }),
    bundleIds.length
      ? admin.from("papers").select("subject_id,paper_files(kind)").in("subject_id", bundleIds).eq("is_published", true)
      : Promise.resolve({ data: [] as { subject_id: string; paper_files: unknown[] | null }[], error: null }),
  ]);
  if (subjectsRes.error || publishedRes.error) throw new Error("Could not load your cart. Please try again.");
  const subjects = new Map(((subjectsRes.data ?? []) as SubjectRow[]).map((s) => [s.id, s]));
  const readySets = new Map<string, number>();
  for (const p of (publishedRes.data ?? []) as { subject_id: string; paper_files: unknown[] | null }[])
    if (p.paper_files?.length) readySets.set(p.subject_id, (readySets.get(p.subject_id) ?? 0) + 1);

  const owned = (ownedRes.data ?? []) as Owned[];
  const ownsSubject = new Set(owned.map((o) => o.subject_id).filter((x): x is string => !!x));
  const ownsPaper = new Set(owned.map((o) => o.paper_id).filter((x): x is string => !!x));
  const bundleInCart = new Set(bundleIds);

  const lines: CartLine[] = items.map((item): CartLine => {
    const key = cartKey(item);
    if (item.kind === "subject") {
      const s = subjects.get(item.id);
      const info = subjectById(item.id);
      const price = s?.bundle_price_paise ?? 0;
      const base = {
        key,
        kind: "subject" as const,
        id: item.id,
        subjectId: item.id,
        classLevel: info?.classLevel ?? "",
        subjectName: info?.name ?? "Subject",
        slug: info?.slug ?? "",
        setNo: null,
        title: info ? `${info.name} — all ${SETS_PER_SUBJECT} sets` : "Subject bundle",
        pricePaise: price,
        comparePaise: Math.max(BUNDLE_COMPARE_PAISE, price),
        discountPaise: 0,
      };
      if (!s || !info || !s.is_bundle_on_sale || !readySets.get(item.id))
        return { ...base, finalPaise: 0, status: "unavailable", note: "This bundle is not on sale right now." };
      if (ownsSubject.has(item.id)) return { ...base, finalPaise: 0, status: "owned", note: "You already own this bundle." };
      return { ...base, finalPaise: price, status: "ok", note: null };
    }
    const p = papers.get(item.id);
    const info = p ? subjectById(p.subject_id) : undefined;
    const price = p?.price_paise ?? 0;
    const base = {
      key,
      kind: "paper" as const,
      id: item.id,
      subjectId: p?.subject_id ?? "",
      classLevel: info?.classLevel ?? "",
      subjectName: info?.name ?? "Practice set",
      slug: info?.slug ?? "",
      setNo: p?.set_no ?? null,
      title: info && p ? setTitle(info, p.set_no) : "Practice set",
      pricePaise: price,
      comparePaise: Math.max(SET_COMPARE_PAISE, price),
      discountPaise: 0,
    };
    if (!p || !info || !p.is_published || !p.paper_files?.length)
      return { ...base, finalPaise: 0, status: "unavailable", note: "This set is not on sale right now." };
    if (ownsPaper.has(p.id) || ownsSubject.has(p.subject_id)) return { ...base, finalPaise: 0, status: "owned", note: "You already own this set." };
    if (bundleInCart.has(p.subject_id))
      return { ...base, finalPaise: 0, status: "covered", note: `Already included in the ${info.name} bundle in your cart.` };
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
      buyable.map((l) => ({ key: l.key, kind: l.kind, subjectId: l.subjectId, classLevel: l.classLevel, basePaise: l.pricePaise })),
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
  return { quote, couponId };
}
