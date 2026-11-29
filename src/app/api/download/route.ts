import { NextResponse } from "next/server";
import { downloadName, subjectById, type FileKind } from "@/lib/catalog";
import { userOwnsPaper } from "@/lib/data";
import { LIMITS, allow, tooMany } from "@/lib/ratelimit";
import { resolveStoragePath } from "@/lib/storage";
import { createAdminClient, getUser, isAdmin } from "@/lib/supabase/server";
import { watermarkDocx, watermarkPdf } from "@/lib/watermark";

export const maxDuration = 30;

const KINDS: FileKind[] = ["docx", "pdf", "answer_key"];
const TYPES: Record<FileKind, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  answer_key: "application/pdf",
};

// GET /api/download?paper=<paperId>&kind=docx|pdf|answer_key
// Checks the purchase, then sends the file personalised with the buyer's email (the stored original is never changed).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const paperId = url.searchParams.get("paper") || "";
  const kind = (url.searchParams.get("kind") || "pdf") as FileKind;
  if (!KINDS.includes(kind)) return NextResponse.json({ error: "Unknown file type." }, { status: 400 });
  const user = await getUser();
  if (!user) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent("/account")}`, url));

  if (!(await allow(LIMITS.download, user.id)))
    return tooMany(LIMITS.download, "Too many downloads in a short time. Please wait a while and try again.");
  if (!(await userOwnsPaper(user.id, paperId)) && !(await isAdmin(user)))
    return NextResponse.json({ error: "You have not purchased this set." }, { status: 403 });

  const admin = createAdminClient();
  const { data: file } = await admin
    .from("paper_files")
    .select("storage_path,papers(set_no,subject_id)")
    .eq("paper_id", paperId)
    .eq("kind", kind)
    .maybeSingle();
  if (!file) return NextResponse.json({ error: "File not found." }, { status: 404 });

  const paper = file.papers as unknown as { set_no: number; subject_id: string } | null;
  const subject = paper ? subjectById(paper.subject_id) : undefined;
  const name = subject && paper ? downloadName(subject, paper.set_no, kind) : kind === "docx" ? "Practice Paper.docx" : "Practice Paper.pdf";
  const { bucket, path } = resolveStoragePath(file.storage_path);
  const { data: blob, error } = await admin.storage.from(bucket).download(path);
  if (error || !blob) return NextResponse.json({ error: "Could not load the file. Please try again." }, { status: 500 });

  const original = new Uint8Array(await blob.arrayBuffer());
  let body: Uint8Array = original;
  try {
    const stamp = { email: user.email || `account ${user.id.slice(0, 8)}`, date: new Date() };
    body = kind === "docx" ? await watermarkDocx(original, stamp) : await watermarkPdf(original, stamp);
  } catch (e) {
    // Never leave a paying customer without their paper: send the original if a file can't be stamped.
    console.error("watermark failed", paperId, kind, e instanceof Error ? e.message : e);
  }

  return new NextResponse(Buffer.from(body), {
    headers: {
      "Content-Type": TYPES[kind],
      "Content-Length": String(body.byteLength),
      "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7E]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
