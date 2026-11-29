import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { ProductCard } from "@/components/ProductCard";
import { subjectById, type Subject } from "@/lib/catalog";
import { getCatalogSummary } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createAdminClient, getUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Favourites", robots: { index: false, follow: true } };

export default async function FavouritesPage() {
  const user = isSupabaseConfigured ? await getUser() : null;

  let subjects: Subject[] = [];
  let problem: string | null = null;
  if (user) {
    const { data, error } = await createAdminClient()
      .from("favorites")
      .select("subject_id,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (error) problem = "Favourites are not available yet. Please try again later.";
    subjects = (data ?? []).map((r) => subjectById(r.subject_id as string)).filter((s): s is Subject => !!s);
  }
  const summary = subjects.length ? await getCatalogSummary() : {};

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <p className="eyebrow">Saved for later</p>
      <h1 className="font-display mt-2 text-4xl font-semibold">Favourites</h1>
      <p className="mt-2 text-sm text-muted">Tap the heart on any subject to save it here. Your favourites are kept on your account, on every device.</p>

      {!user ? (
        <Panel
          title="Sign in to see your favourites"
          text="Favourites are saved to your account, so you need to be signed in."
          actions={
            <>
              <Link href="/login?next=/favourites" className="btn btn-primary">
                Sign in
              </Link>
              <Link href="/papers" className="btn btn-outline">
                Browse papers
              </Link>
            </>
          }
        />
      ) : problem ? (
        <Panel title="Something went wrong" text={problem} actions={null} />
      ) : subjects.length === 0 ? (
        <Panel
          title="No favourites yet"
          text="Open any subject and tap the heart to keep it here for later."
          actions={
            <>
              <Link href="/classes/10" className="btn btn-primary">
                Class 10 subjects
              </Link>
              <Link href="/classes/12" className="btn btn-primary">
                Class 12 subjects
              </Link>
            </>
          }
        />
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {subjects.map((s) => (
            <ProductCard key={s.id} subject={s} summary={summary[s.id]} refreshOnFavourite />
          ))}
        </div>
      )}
    </div>
  );
}

function Panel({ title, text, actions }: { title: string; text: string; actions: React.ReactNode }) {
  return (
    <div className="card mx-auto mt-8 max-w-xl p-10 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-red-50 text-red-500">
        <Icon name="heart" className="h-7 w-7" />
      </span>
      <h2 className="font-display mt-4 text-2xl font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-muted">{text}</p>
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}
