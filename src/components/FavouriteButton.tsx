"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "./Icon";

/** Favourite subjects of the signed-in user, loaded once per visit and shared by every heart on the page. */
type State = { loaded: boolean; signedIn: boolean; ids: Set<string> };
let state: State = { loaded: false, signedIn: false, ids: new Set() };
let loading: Promise<void> | null = null;
let focusBound = false;
const listeners = new Set<() => void>();
const SERVER: State = { loaded: false, signedIn: false, ids: new Set() };

function set(next: State) {
  state = next;
  listeners.forEach((l) => l());
}
function load(force = false) {
  if (loading && !force) return loading;
  loading = fetch("/api/favourites", { cache: "no-store" })
    .then((r) => r.json())
    .then((out: { signedIn?: boolean; ids?: string[] }) => set({ loaded: true, signedIn: !!out.signedIn, ids: new Set(out.ids ?? []) }))
    .catch(() => set({ ...state, loaded: true }));
  return loading;
}
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function FavouriteButton({
  subjectId,
  subjectName,
  variant = "icon",
  refreshOnChange = false,
}: {
  subjectId: string;
  subjectName: string;
  variant?: "icon" | "pill";
  refreshOnChange?: boolean;
}) {
  const fav = useSyncExternalStore(subscribe, () => state, () => SERVER);
  const router = useRouter();
  const pathname = usePathname();
  const [error, setError] = useState<string | null>(null);
  const on = fav.ids.has(subjectId);

  useEffect(() => {
    void load();
    // Signing in or out on another tab, or coming back to the page: refresh the hearts (one listener for all hearts).
    if (!focusBound) {
      focusBound = true;
      window.addEventListener("focus", () => void load(true));
    }
  }, []);

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setError(null);
    if (!fav.loaded) await load();
    if (!state.signedIn) {
      router.push(`/login?next=${encodeURIComponent(pathname)}`);
      return;
    }
    const next = !state.ids.has(subjectId);
    const ids = new Set(state.ids);
    if (next) ids.add(subjectId);
    else ids.delete(subjectId);
    set({ ...state, ids }); // show it straight away
    const res = await fetch("/api/favourites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subjectId, favourite: next }),
    }).catch(() => null);
    if (!res?.ok) {
      const out = res ? await res.json().catch(() => ({})) : {};
      const back = new Set(state.ids);
      if (next) back.delete(subjectId);
      else back.add(subjectId);
      set({ ...state, ids: back });
      setError((out as { error?: string }).error || "Could not save. Please try again.");
      setTimeout(() => setError(null), 4000);
      return;
    }
    if (refreshOnChange) router.refresh();
  }

  const label = on ? `Remove ${subjectName} from favourites` : `Add ${subjectName} to favourites`;
  if (variant === "pill") {
    return (
      <span className="inline-flex flex-col">
        <button
          type="button"
          onClick={toggle}
          aria-pressed={on}
          aria-label={label}
          className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
            on ? "border-red-200 bg-red-50 text-red-600" : "border-line bg-white text-ink-soft hover:border-ink hover:text-ink"
          }`}
        >
          <Icon name="heart" className={`h-4 w-4 ${on ? "fill-current" : ""}`} />
          {on ? "In favourites" : "Add to favourites"}
        </button>
        {error && <span className="mt-1 text-xs text-red-700">{error}</span>}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={label}
      title={error ?? label}
      className={`grid h-9 w-9 place-items-center rounded-full bg-white/95 shadow-sm ring-1 transition hover:scale-105 ${
        error ? "ring-red-300" : "ring-black/5"
      } ${on ? "text-red-500" : "text-ink-soft hover:text-red-500"}`}
    >
      <Icon name="heart" className={`h-[18px] w-[18px] ${on ? "fill-current" : ""}`} />
    </button>
  );
}
