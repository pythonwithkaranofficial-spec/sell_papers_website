"use client";
import { createContext, useContext, useEffect, useState } from "react";

/** What the visitor owns of one subject, loaded in the browser so the subject page itself can be pre-built. */
export type Ownership = { loaded: boolean; signedIn: boolean | null; ownsBundle: boolean; papers: Set<string> };

const EMPTY: Ownership = { loaded: false, signedIn: null, ownsBundle: false, papers: new Set() };
const Ctx = createContext<Ownership>(EMPTY);
export const useOwnership = () => useContext(Ctx);

export function OwnershipProvider({ subjectId, children }: { subjectId: string; children: React.ReactNode }) {
  const [state, setState] = useState<Ownership>(EMPTY);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(`/api/owned?subject=${encodeURIComponent(subjectId)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((o: { signedIn?: boolean; ownsBundle?: boolean; papers?: string[] }) => {
          if (alive) setState({ loaded: true, signedIn: !!o.signedIn, ownsBundle: !!o.ownsBundle, papers: new Set(o.papers ?? []) });
        })
        .catch(() => {
          if (alive) setState((s) => ({ ...s, loaded: true }));
        });
    void load();
    // After a purchase on this page (or signing in on another tab), refresh what is owned.
    const again = () => void load();
    window.addEventListener("cbse-owned-changed", again);
    window.addEventListener("focus", again);
    return () => {
      alive = false;
      window.removeEventListener("cbse-owned-changed", again);
      window.removeEventListener("focus", again);
    };
  }, [subjectId]);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}
