// Combos: several subject bundles sold together at one price (shared by server and browser; no secrets).
import { SUBJECTS } from "./catalog";
import { packLabel, parsePackId } from "./packs";

export type Combo = { id: string; title: string; classLevel: "10" | "12"; subjectIds: string[]; pricePaise: number; comparePaise: number; onSale: boolean };

/** Used until the combos table exists (and as its starting values). */
export const DEFAULT_COMBOS: Combo[] = [
  {
    id: "class-10-all",
    title: "All Class 10 subjects",
    classLevel: "10",
    subjectIds: SUBJECTS.filter((s) => s.classLevel === "10").map((s) => s.id),
    pricePaise: 399900,
    comparePaise: 559300,
    onSale: true,
  },
];

export const isComboId = (id: string) => /^class-(10|12)-[a-z0-9-]{2,40}$/.test(id) && !SUBJECTS.some((s) => s.id === id);

/** Readable name for an order group (orders.pack_id): a set pack or a combo. */
export function groupTitle(groupId: string, combos: { id: string; title: string }[] = DEFAULT_COMBOS): string {
  const pack = parsePackId(groupId);
  if (pack) {
    const s = SUBJECTS.find((x) => x.id === pack.subjectId);
    return `${s ? `Class ${s.classLevel} ${s.name}` : pack.subjectId} — ${packLabel(pack)} (${pack.size}-set pack)`;
  }
  return combos.find((c) => c.id === groupId)?.title ?? groupId;
}
