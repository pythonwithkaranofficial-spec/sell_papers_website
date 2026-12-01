"use client";
import { useSyncExternalStore } from "react";
import { CART_LIMIT, cartKey, type CartItem } from "@/lib/cart-shared";
import { DEFAULT_COMBOS, isComboId } from "@/lib/combos";
import { parsePackId, within } from "@/lib/packs";

/**
 * A cart item in the browser. subjectId lets a bundle replace that subject's sets and packs; setNo (single sets)
 * lets a pack replace the sets inside it. Prices are never stored here.
 */
export type StoredItem = CartItem & { subjectId: string; setNo?: number; /** combos: the subjects inside */ subjectIds?: string[] };

const KEY = "cbse-cart-v1";
const EVENT = "cbse-cart-change";
const EMPTY: StoredItem[] = [];

let cache: { raw: string | null; items: StoredItem[] } = { raw: null, items: EMPTY };

function read(): StoredItem[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.items; // same snapshot object until the cart really changes
  let items: StoredItem[] = EMPTY;
  try {
    const parsed = JSON.parse(raw || "[]") as unknown;
    if (Array.isArray(parsed)) {
      const seen = new Set<string>();
      items = parsed.filter((x): x is StoredItem => {
        const ok =
          !!x &&
          (x.kind === "paper" || x.kind === "subject" || (x.kind === "pack" && !!parsePackId(String(x.id))) || (x.kind === "combo" && isComboId(String(x.id)))) &&
          typeof x.id === "string" &&
          typeof x.subjectId === "string" &&
          !seen.has(cartKey(x));
        if (ok) seen.add(cartKey(x));
        return ok;
      });
    }
  } catch {}
  cache = { raw, items };
  return items;
}

function write(items: StoredItem[]) {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(items.map(({ kind, id, subjectId, setNo, subjectIds }) => ({ kind, id, subjectId, ...(setNo ? { setNo } : {}), ...(subjectIds ? { subjectIds } : {}) }))),
    );
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) cb(); // another tab changed the cart
  };
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

/** The cart, live (updates in every tab). Empty while the page is first rendering on the server. */
export function useCart() {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export type AddResult = { added: boolean; replaced: number; reason?: "full" | "covered" | "present" };

/** Is this item already included in something bigger that is in the cart (the bundle, or a larger pack)? */
/** Subjects inside a combo item (stored with it; falls back to the built-in definition). */
const comboSubjects = (i: StoredItem) => i.subjectIds ?? DEFAULT_COMBOS.find((c) => c.id === i.id)?.subjectIds ?? [];

export function coveredBy(items: StoredItem[], item: StoredItem): StoredItem | null {
  if (item.kind === "combo") return null;
  const combo = items.find((i) => i.kind === "combo" && comboSubjects(i).includes(item.kind === "subject" ? item.id : item.subjectId));
  if (combo) return combo;
  if (item.kind === "subject") return null;
  const bundle = items.find((i) => i.kind === "subject" && i.id === item.subjectId);
  if (bundle) return bundle;
  const mine = item.kind === "pack" ? parsePackId(item.id) : item.setNo ? { from: item.setNo, to: item.setNo, size: 1 } : null;
  if (!mine) return null;
  return (
    items.find((i) => {
      if (i.kind !== "pack" || i.subjectId !== item.subjectId || i.id === item.id) return false;
      const o = parsePackId(i.id);
      return !!o && o.size > mine.size && within(mine, o);
    }) ?? null
  );
}

/**
 * Adds an item once. A bundle replaces that subject's sets and packs; a pack replaces the single sets and smaller
 * packs inside it. Anything already included in something bigger in the cart is refused.
 */
export function addToCart(item: StoredItem): AddResult {
  const items = read();
  if (items.some((i) => cartKey(i) === cartKey(item))) return { added: false, replaced: 0, reason: "present" };
  if (coveredBy(items, item)) return { added: false, replaced: 0, reason: "covered" };
  let next = items;
  if (item.kind === "combo") {
    const inside = new Set(comboSubjects(item));
    next = items.filter((i) => i.kind === "combo" || !inside.has(i.kind === "subject" ? i.id : i.subjectId));
  } else if (item.kind === "subject") {
    next = items.filter((i) => !((i.kind === "paper" || i.kind === "pack") && i.subjectId === item.id));
  } else if (item.kind === "pack") {
    const me = parsePackId(item.id);
    next = items.filter((i) => {
      if (!me || i.subjectId !== item.subjectId) return true;
      if (i.kind === "paper") return !(i.setNo && i.setNo >= me.from && i.setNo <= me.to);
      if (i.kind === "pack") { const o = parsePackId(i.id); return !(o && within(o, me)); }
      return true;
    });
  }
  const replaced = items.length - next.length;
  if (next.length >= CART_LIMIT) return { added: false, replaced: 0, reason: "full" };
  write([...next, { kind: item.kind, id: item.id, subjectId: item.subjectId, ...(item.setNo ? { setNo: item.setNo } : {}), ...(item.subjectIds ? { subjectIds: item.subjectIds } : {}) }]);
  window.dispatchEvent(new CustomEvent("cbse-cart-added", { detail: { kind: item.kind, replaced } }));
  return { added: true, replaced };
}

export function removeFromCart(keys: string[]) {
  if (!keys.length) return;
  const drop = new Set(keys);
  write(read().filter((i) => !drop.has(cartKey(i))));
}

export function clearCart() {
  write([]);
}
