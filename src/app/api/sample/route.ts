import { NextResponse } from "next/server";
import { setTitle, subjectById } from "@/lib/catalog";
import { site } from "@/lib/site";
import { LIMITS, allow, ipKey, tooMany } from "@/lib/ratelimit";
import { resolveStoragePath } from "@/lib/storage";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createAdminClient } from "@/lib/supabase/server";
import { makeSamplePdf } from "@/lib/watermark";

export const maxDuration = 30;
const SAMPLE_PAGES = 2;

// GET /api/sample?subject=<subject id> → free preview: the first pages of the subject's first available set
// (question paper only, never the answer key), marked "FREE SAMPLE". No sign-in needed.
// Cached by Vercel's CDN for a day, so most visitors never reach this code.
export async function GET(req: Request) {
  const subjectId = new URL(req.url).searchParams.get("subject") || "";
  const subject = subjectById(subjectId);
  if (!subject) return NextResponse.json({ error: "Unknown subject." }, { status: 404 });
  if (!isSupabaseConfigured) return NextResponse.json({ error: "Samples are not available yet." }, { status: 503 });
  if (!(await allow(LIMITS.sample, ipKey(req)))) return tooMany(LIMITS.sample);

  const admin = createAdminClient();
  const { data } = await admin
    .from("papers")
    .select("set_no,paper_files(kind,storage_path)")
    .eq("subject_id", subject.id)
    .eq("is_published", true)
    .order("set_no")
    .limit(30);
  const paper = ((data ?? []) as { set_no: number; paper_files: { kind: string; storage_path: string }[] | null }[]).find((p) =>
    p.paper_files?.some((f) => f.kind === "pdf"),
  );
  const file = paper?.paper_files?.find((f) => f.kind === "pdf");
  if (!paper || !file) return NextResponse.json({ error: "A sample for this subject is coming soon." }, { status: 404 });

  const { bucket, path } = resolveStoragePath(file.storage_path);
  const { data: blob, error } = await admin.storage.from(bucket).download(path);
  if (error || !blob) return NextResponse.json({ error: "Could not load the sample. Please try again." }, { status: 500 });

  const title = setTitle(subject, paper.set_no);
  let host = site.url;
  try {
    host = new URL(site.url).host;
  } catch {}
  const { bytes } = await makeSamplePdf(new Uint8Array(await blob.arrayBuffer()), { pages: SAMPLE_PAGES, title: `Class ${subject.classLevel} ${title}`, site: host });
  const name = `${title} - Free Sample.pdf`;
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `inline; filename="${name.replace(/[^\x20-\x7E]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
