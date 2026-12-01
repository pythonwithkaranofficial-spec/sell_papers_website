// Set packs: consecutive sets of one subject sold together (shared by server and browser; no secrets).
//   5 sets  → 1–5, 6–10, 11–15, 16–20, 21–25, 26–30
//   10 sets → 1–10, 11–20, 21–30
//   15 sets → 1–15, 16–30
// The whole subject (30 sets) is the existing bundle. A pack purchase unlocks each of its sets individually.
import { SETS_PER_SUBJECT } from "./site";

export const PACK_SIZES = [5, 10, 15] as const;
export type PackSize = (typeof PACK_SIZES)[number];

export type PackPrice = { size: PackSize; pricePaise: number; comparePaise: number; onSale: boolean };

/** Used until the pack_prices table exists (and as the starting values in it). */
export const DEFAULT_PACK_PRICES: PackPrice[] = [
  { size: 5, pricePaise: 13900, comparePaise: 24900, onSale: true },
  { size: 10, pricePaise: 27500, comparePaise: 49900, onSale: true },
  { size: 15, pricePaise: 40900, comparePaise: 78900, onSale: true },
];

export type PackRef = { subjectId: string; from: number; to: number; size: PackSize };

/** Pack id as stored in the cart: "<subjectId>:<from>-<to>", e.g. "class-10-science:6-10". */
export const packId = (subjectId: string, from: number, to: number) => `${subjectId}:${from}-${to}`;

/** Parses and validates a pack id (aligned ranges of an allowed size only). */
export function parsePackId(id: string): PackRef | null {
  const m = /^([a-z0-9-]{3,60}):(\d{1,2})-(\d{1,2})$/.exec(id);
  if (!m) return null;
  const from = Number(m[2]), to = Number(m[3]), size = to - from + 1;
  if (!(PACK_SIZES as readonly number[]).includes(size) || from < 1 || to > SETS_PER_SUBJECT || (from - 1) % size !== 0) return null;
  return { subjectId: m[1], from, to, size: size as PackSize };
}

/** All packs of one size for a subject, in order. */
export function packsOfSize(subjectId: string, size: PackSize): PackRef[] {
  const out: PackRef[] = [];
  for (let from = 1; from + size - 1 <= SETS_PER_SUBJECT; from += size) out.push({ subjectId, from, to: from + size - 1, size });
  return out;
}

export const packLabel = (p: { from: number; to: number }) => `Sets ${p.from}–${p.to}`;

/** True when range a lies completely inside range b. */
export const within = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from >= b.from && a.to <= b.to;

/** "₹27.80" style price per set, for showing value. */
export const perSet = (pricePaise: number, sets: number) => `₹${(pricePaise / 100 / sets).toFixed(2)}`;

/** % saved against the struck-through price (whole number). */
export const savingPct = (price: number, compare: number) => (compare > price ? Math.round((1 - price / compare) * 100) : 0);

/**
 * "Complete your pack / bundle": when the buyer already owns some of the sets, they pay only for the rest at the
 * same rate per set, rounded down to whole rupees (never below ₹1). E.g. a ₹139 5-set pack with 1 set owned → ₹111.
 */
export function completionPrice(pricePaise: number, total: number, owned: number) {
  if (owned <= 0) return pricePaise;
  const left = Math.max(0, total - owned);
  return Math.max(100, Math.floor((pricePaise * left) / total / 100) * 100);
}
