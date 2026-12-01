import { NextResponse } from "next/server";
import { subjectById } from "@/lib/catalog";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient, getUser } from "@/lib/supabase/server";

const noStore = { "Cache-Control": "private, no-store" };

// GET /api/owned?subject=<id> → is the visitor signed in, and what of this subject do they own?
// Lets subject pages be pre-built (instant) while "Owned" badges and download buttons fill in afterwards.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const many = url.searchParams.get("subjects");
  if (many !== null) {
    // combo banner: which of these subject bundles does the visitor own?
    const ids = many.split(",").filter((id) => subjectById(id)).slice(0, 30);
    if (!isSupabaseConfigured) return NextResponse.json({ signedIn: false, ownsSubjects: [] }, { headers: noStore });
    const user = await getUser();
    if (!user) return NextResponse.json({ signedIn: false, ownsSubjects: [] }, { headers: noStore });
    const supabase = await createClient();
    const { data } = await supabase.from("purchases").select("subject_id").eq("user_id", user.id).in("subject_id", ids);
    return NextResponse.json({ signedIn: true, ownsSubjects: (data ?? []).map((r) => r.subject_id as string) }, { headers: noStore });
  }
  const subjectId = url.searchParams.get("subject") || "";
  if (!subjectById(subjectId)) return NextResponse.json({ error: "Unknown subject." }, { status: 400 });
  if (!isSupabaseConfigured) return NextResponse.json({ signedIn: false, ownsBundle: false, papers: [] }, { headers: noStore });
  const user = await getUser();
  if (!user) return NextResponse.json({ signedIn: false, ownsBundle: false, papers: [] }, { headers: noStore });

  // The visitor's own purchases (row-level security: they can only read their own).
  const supabase = await createClient();
  const { data } = await supabase.from("purchases").select("paper_id,subject_id,papers(subject_id)").eq("user_id", user.id);
  const rows = (data ?? []) as unknown as { paper_id: string | null; subject_id: string | null; papers: { subject_id: string } | null }[];
  const ownsBundle = rows.some((r) => r.subject_id === subjectId);
  const papers = rows.filter((r) => r.paper_id && r.papers?.subject_id === subjectId).map((r) => r.paper_id as string);
  return NextResponse.json({ signedIn: true, ownsBundle, papers }, { headers: noStore });
}
