// Cart types shared by the browser and the server (no secrets, no server imports).
import { isComboId } from "./combos";
import { parsePackId } from "./packs";

/** What the browser keeps in the cart: just the item, never a price. */
export type CartItem = { kind: "paper" | "subject" | "pack" | "combo"; id: string };

export const cartKey = (i: { kind: string; id: string }) => `${i.kind === "subject" ? "s" : i.kind === "pack" ? "k" : i.kind === "combo" ? "c" : "p"}:${i.id}`;

/** Most items one cart may hold (a whole class is fewer than 15 bundles). */
export const CART_LIMIT = 60;

export type CartLineStatus = "ok" | "owned" | "unavailable" | "covered";

/** One priced line, as calculated by the server. */
export type CartLine = {
  key: string;
  kind: "paper" | "subject" | "pack" | "combo";
  id: string;
  subjectId: string;
  classLevel: string;
  subjectName: string;
  slug: string;
  setNo: number | null;
  title: string;
  pricePaise: number;
  comparePaise: number;
  discountPaise: number;
  finalPaise: number;
  status: CartLineStatus;
  note: string | null;
  /** pack lines: the sets it contains */
  setCount?: number;
  /** complete-your-pack/bundle: how many of its sets (or subjects, for a combo) the buyer already owns */
  ownedCount?: number;
};

export type CartQuote = {
  lines: CartLine[];
  subtotalPaise: number; // items that can be bought
  comparePaise: number; // struck-through total
  discountPaise: number; // coupon
  totalPaise: number;
  coupon: { code: string; summary: string } | null;
  couponError: string | null;
  signedIn: boolean;
};

/** Accepts only well-formed items, removes duplicates, keeps the order the buyer added them in. */
export function cleanCart(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CartItem[] = [];
  for (const r of raw) {
    const kind = (r as { kind?: unknown } | null)?.kind;
    const id = (r as { id?: unknown } | null)?.id;
    if (kind !== "paper" && kind !== "subject" && kind !== "pack" && kind !== "combo") continue;
    if (typeof id !== "string") continue;
    if (kind === "pack" ? !parsePackId(id) : kind === "combo" ? !isComboId(id) : !/^[A-Za-z0-9_-]{1,64}$/.test(id)) continue;
    const item: CartItem = { kind, id };
    const k = cartKey(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
    if (out.length >= CART_LIMIT) break;
  }
  return out;
}
