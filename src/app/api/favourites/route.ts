import { NextResponse } from "next/server";
import { subjectById } from "@/lib/catalog";
import { LIMITS, allow, tooMany } from "@/lib/ratelimit";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createAdminClient, getUser } from "@/lib/supabase/server";

const noStore = { "Cache-Control": "no-store" };
const notReady = (msg: string) => /relation|does not exist|schema cache/i.test(msg);

// GET → the signed-in user's favourite subject ids.
export async function GET() {
  if (!isSupabaseConfigured) return NextResponse.json({ signedIn: false, ids: [] }, { headers: noStore });
  const user = await getUser();
  if (!user) return NextResponse.json({ signedIn: false, ids: [] }, { headers: noStore });
  const { data, error } = await createAdminClient().from("favorites").select("subject_id").eq("user_id", user.id).order("created_at");
  if (error) return NextResponse.json({ signedIn: true, ids: [], error: notReady(error.message) ? "Favourites are not available yet." : error.message }, { headers: noStore });
  return NextResponse.json({ signedIn: true, ids: (data ?? []).map((r) => r.subject_id as string) }, { headers: noStore });
}

// POST { subjectId, favourite: boolean } → add or remove one favourite.
export async function POST(req: Request) {
  if (!isSupabaseConfigured) return NextResponse.json({ error: "Favourites are not available yet." }, { status: 503 });
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in to save favourites." }, { status: 401 });
  if (!(await allow(LIMITS.favourite, user.id))) return tooMany(LIMITS.favourite);
  const body = (await req.json().catch(() => ({}))) as { subjectId?: string; favourite?: boolean };
  if (!body.subjectId || !subjectById(body.subjectId)) return NextResponse.json({ error: "Unknown subject." }, { status: 400 });
  const admin = createAdminClient();
  const { error } = body.favourite
    ? await admin.from("favorites").upsert({ user_id: user.id, subject_id: body.subjectId }, { onConflict: "user_id,subject_id", ignoreDuplicates: true })
    : await admin.from("favorites").delete().eq("user_id", user.id).eq("subject_id", body.subjectId);
  if (error) return NextResponse.json({ error: notReady(error.message) ? "Favourites are not available yet." : "Could not save. Please try again." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
