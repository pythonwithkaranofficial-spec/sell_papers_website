"use client";
import { useSyncExternalStore } from "react";
import { CART_LIMIT, cartKey, type CartItem } from "@/lib/cart-shared";

/** A cart item in the browser. subjectId lets a bundle replace that subject's single sets. Prices are never stored here. */
export type StoredItem = CartItem & { subjectId: string };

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
          (x.kind === "paper" || x.kind === "subject") &&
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
    localStorage.setItem(KEY, JSON.stringify(items.map(({ kind, id, subjectId }) => ({ kind, id, subjectId }))));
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

/**
 * Adds an item once. A bundle replaces that subject's single sets (it already contains them);
 * a single set is refused while its subject's bundle is in the cart.
 */
export function addToCart(item: StoredItem): AddResult {
  const items = read();
  if (items.some((i) => cartKey(i) === cartKey(item))) return { added: false, replaced: 0, reason: "present" };
  if (item.kind === "paper" && items.some((i) => i.kind === "subject" && i.id === item.subjectId))
    return { added: false, replaced: 0, reason: "covered" };
  let next = items;
  let replaced = 0;
  if (item.kind === "subject") {
    next = items.filter((i) => !(i.kind === "paper" && i.subjectId === item.id));
    replaced = items.length - next.length;
  }
  if (next.length >= CART_LIMIT) return { added: false, replaced: 0, reason: "full" };
  write([...next, { kind: item.kind, id: item.id, subjectId: item.subjectId }]);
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
