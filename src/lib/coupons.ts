import "server-only";
import { createAdminClient } from "./supabase/server";

type AdminClient = ReturnType<typeof createAdminClient>;

export type Coupon = {
  id: string;
  code: string;
  description: string | null;
  discount_type: "percent" | "flat";
  discount_value: number;
  applies_to: "all" | "sets" | "bundles";
  class_level: "10" | "12" | null;
  subject_ids: string[] | null;
  min_amount_paise: number;
  max_uses: number | null;
  per_user_limit: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  created_at: string;
};

/** What the browser needs to show a discount (no usage numbers, no internal ids). */
export type PublicCoupon = Pick<
  Coupon,
  "code" | "description" | "discount_type" | "discount_value" | "applies_to" | "class_level" | "subject_ids" | "min_amount_paise"
>;

export const normaliseCode = (raw: unknown) =>
  String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 32);

/** Discount in paise for a price, rounded down to whole rupees; the final price never drops below ₹1. */
export function discountFor(c: Pick<Coupon, "discount_type" | "discount_value">, basePaise: number) {
  const raw = c.discount_type === "percent" ? (basePaise * Math.min(c.discount_value, 90)) / 100 : c.discount_value;
  const rupees = Math.floor(raw / 100) * 100;
  return Math.max(0, Math.min(rupees, basePaise - 100));
}

export function summary(c: Pick<Coupon, "discount_type" | "discount_value" | "applies_to" | "class_level" | "min_amount_paise">) {
  const off = c.discount_type === "percent" ? `${c.discount_value}% off` : `₹${c.discount_value / 100} off`;
  const on = c.applies_to === "sets" ? "single sets" : c.applies_to === "bundles" ? "subject bundles" : "sets and bundles";
  const cls = c.class_level ? ` (Class ${c.class_level})` : "";
  const min = c.min_amount_paise > 0 ? `, on orders of ₹${c.min_amount_paise / 100}+` : "";
  return `${off} ${on}${cls}${min}`;
}

type Item = { kind: "paper" | "subject"; subjectId: string; classLevel: string; basePaise: number };

/** Rules that don't depend on who is buying. Returns a customer-friendly error, or null when it applies. */
function ruleError(c: Coupon, item?: Item, checkMin = true) {
  const now = Date.now();
  if (!c.is_active) return "This coupon is not active.";
  if (c.starts_at && new Date(c.starts_at).getTime() > now) return "This coupon is not active yet.";
  if (c.ends_at && new Date(c.ends_at).getTime() < now) return "This coupon has expired.";
  if (!item) return null;
  if (c.applies_to === "sets" && item.kind !== "paper") return "This coupon works on single sets only.";
  if (c.applies_to === "bundles" && item.kind !== "subject") return "This coupon works on subject bundles only.";
  if (c.class_level && c.class_level !== item.classLevel) return `This coupon is for Class ${c.class_level} only.`;
  if (c.subject_ids?.length && !c.subject_ids.includes(item.subjectId)) return "This coupon doesn't apply to this subject.";
  if (checkMin && item.basePaise < c.min_amount_paise) return `This coupon needs an order of at least ₹${c.min_amount_paise / 100}.`;
  return null;
}

async function loadCoupon(admin: AdminClient, code: string) {
  const { data, error } = await admin.from("coupons").select("*").eq("code", code).maybeSingle();
  if (error) return { coupon: null, error: /relation|does not exist|schema cache/i.test(error.message) ? "Coupons are not available yet." : error.message };
  return { coupon: (data as Coupon | null) ?? null, error: null };
}

/** For the "Apply" button: is the code real and currently valid? (Item-specific checks happen at checkout.) */
export async function lookupCoupon(admin: AdminClient, rawCode: unknown, userId: string | null = null) {
  const code = normaliseCode(rawCode);
  if (!code) return { ok: false as const, error: "Enter a coupon code." };
  const { coupon, error } = await loadCoupon(admin, code);
  if (error) return { ok: false as const, error };
  if (!coupon) return { ok: false as const, error: "That coupon code doesn't exist." };
  const why = ruleError(coupon) ?? (await usageError(admin, coupon, userId));
  if (why) return { ok: false as const, error: why };
  const pub: PublicCoupon = {
    code: coupon.code,
    description: coupon.description,
    discount_type: coupon.discount_type,
    discount_value: coupon.discount_value,
    applies_to: coupon.applies_to,
    class_level: coupon.class_level,
    subject_ids: coupon.subject_ids,
    min_amount_paise: coupon.min_amount_paise,
  };
  return { ok: true as const, coupon: pub, summary: summary(coupon) };
}

/** Paid uses of a coupon. A cart paid in one go counts as ONE use, even when the coupon discounted several items. */
export function countUses(rows: { id: string; checkout_id?: string | null }[]) {
  return new Set(rows.map((r) => r.checkout_id || r.id)).size;
}

async function usageError(admin: AdminClient, c: Coupon, userId: string | null) {
  if (c.max_uses) {
    const { data } = await admin.from("orders").select("*").eq("coupon_id", c.id).eq("status", "paid").limit(100000);
    if (countUses((data ?? []) as { id: string; checkout_id?: string | null }[]) >= c.max_uses) return "This coupon has been fully used.";
  }
  if (userId) {
    const { count } = await admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("coupon_id", c.id)
      .eq("user_id", userId)
      .eq("status", "paid");
    // Every coupon works once per account (a whole cart is one use).
    if ((count ?? 0) >= 1)
      return `You've already used coupon ${c.code} on this account. Each coupon can be used only once per account.`;
  }
  return null;
}

/** Authoritative check at checkout: returns the discount to apply, or a customer-friendly error. */
export async function applyCoupon(admin: AdminClient, rawCode: unknown, userId: string, item: Item) {
  const code = normaliseCode(rawCode);
  if (!code) return { ok: false as const, error: "Enter a coupon code." };
  const { coupon, error } = await loadCoupon(admin, code);
  if (error) return { ok: false as const, error };
  if (!coupon) return { ok: false as const, error: "That coupon code doesn't exist." };
  const why = ruleError(coupon, item) ?? (await usageError(admin, coupon, userId));
  if (why) return { ok: false as const, error: why };
  const discount = discountFor(coupon, item.basePaise);
  if (discount <= 0) return { ok: false as const, error: "This coupon gives no discount on this item." };
  return { ok: true as const, coupon, discount, finalPaise: item.basePaise - discount };
}

export type CartCouponItem = Item & { key: string };

/**
 * Coupon for a whole cart: percent coupons take their % off every eligible item; flat coupons take the amount
 * off the eligible items together (shared out by price). Whole rupees only, and each item keeps at least ₹1.
 * Returns the discount per item key. Items the coupon doesn't cover simply get 0.
 */
export async function applyCouponToCart(admin: AdminClient, rawCode: unknown, userId: string | null, items: CartCouponItem[]) {
  const code = normaliseCode(rawCode);
  if (!code) return { ok: false as const, error: "Enter a coupon code." };
  const { coupon, error } = await loadCoupon(admin, code);
  if (error) return { ok: false as const, error };
  if (!coupon) return { ok: false as const, error: "That coupon code doesn't exist." };
  const general = ruleError(coupon);
  if (general) return { ok: false as const, error: general };

  const eligible = items.filter((i) => !ruleError(coupon, i, false));
  if (!eligible.length) {
    const why = items.length === 1 ? ruleError(coupon, items[0], false) : null;
    return { ok: false as const, error: why ?? `Coupon ${coupon.code} doesn't apply to anything in your cart (${summary(coupon)}).` };
  }
  const eligibleTotal = eligible.reduce((n, i) => n + i.basePaise, 0);
  if (eligibleTotal < coupon.min_amount_paise)
    return { ok: false as const, error: `Coupon ${coupon.code} needs at least ₹${coupon.min_amount_paise / 100} of eligible items in your cart.` };
  const used = await usageError(admin, coupon, userId);
  if (used) return { ok: false as const, error: used };

  const discounts = new Map<string, number>();
  if (coupon.discount_type === "percent") {
    for (const i of eligible) discounts.set(i.key, discountFor(coupon, i.basePaise));
  } else {
    const total = discountFor(coupon, eligibleTotal);
    let left = total;
    const byPrice = [...eligible].sort((a, b) => b.basePaise - a.basePaise);
    for (const i of byPrice) {
      const share = Math.min(Math.floor((total * i.basePaise) / eligibleTotal / 100) * 100, i.basePaise - 100, left);
      discounts.set(i.key, Math.max(0, share));
      left -= Math.max(0, share);
    }
    for (const i of byPrice) {
      if (left <= 0) break;
      const room = i.basePaise - 100 - (discounts.get(i.key) ?? 0);
      const add = Math.min(room, left);
      if (add > 0) {
        discounts.set(i.key, (discounts.get(i.key) ?? 0) + add);
        left -= add;
      }
    }
  }
  const totalDiscount = [...discounts.values()].reduce((n, d) => n + d, 0);
  if (totalDiscount <= 0) return { ok: false as const, error: "This coupon gives no discount on your cart." };
  return { ok: true as const, coupon, discounts, totalDiscount, summary: summary(coupon) };
}

/** Admin list status of a coupon right now. */
export function couponStatus(c: Coupon, usedCount: number): "active" | "paused" | "expired" | "scheduled" | "usedup" {
  const now = Date.now();
  if (!c.is_active) return "paused";
  if (c.ends_at && new Date(c.ends_at).getTime() < now) return "expired";
  if (c.starts_at && new Date(c.starts_at).getTime() > now) return "scheduled";
  if (c.max_uses && usedCount >= c.max_uses) return "usedup";
  return "active";
}
