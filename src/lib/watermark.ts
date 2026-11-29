import "server-only";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

/**
 * Personalises a purchased paper with the buyer's email (a deterrent against sharing, and a way to trace leaks).
 *  • PDF : a small grey line across the top of every page, a very faint diagonal email across
 *          each page, and the email in the file's properties.
 *  • Word: the same line in every footer, and the email in the file's properties.
 * The stored originals are never changed; every download is stamped on the fly.
 */
export type Stamp = { email: string; date: Date };

// The PDF standard font only knows basic Latin; anything else becomes "?" so stamping can never fail.
const ascii = (s: string) => s.replace(/[^\x20-\x7E]/g, "?").slice(0, 120);
const fmtDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function stampLine(s: Stamp) {
  return `Licensed to ${ascii(s.email)} | ${fmtDate(s.date)} | Personal use only - do not share`;
}

export async function watermarkPdf(input: ArrayBuffer | Uint8Array, s: Stamp): Promise<Uint8Array> {
  const doc = await PDFDocument.load(input, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const line = stampLine(s);
  const email = ascii(s.email);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    // Line across the top of the page: every paper leaves this strip empty (checked on all 9,366 pages),
    // while footers sit at different heights in different subjects.
    let size = 6.5;
    while (font.widthOfTextAtSize(line, size) > width - 120 && size > 4.5) size -= 0.25;
    const w = font.widthOfTextAtSize(line, size);
    page.drawText(line, { x: (width - w) / 2, y: height - 33, size, font, color: rgb(0.45, 0.45, 0.45) });
    // Very faint diagonal email across the middle of the page.
    let big = 34;
    while (font.widthOfTextAtSize(email, big) > Math.hypot(width, height) * 0.7 && big > 14) big -= 1;
    const tw = font.widthOfTextAtSize(email, big);
    const a = Math.atan2(height, width);
    page.drawText(email, {
      x: width / 2 - (Math.cos(a) * tw) / 2,
      y: height / 2 - (Math.sin(a) * tw) / 2,
      size: big,
      font,
      color: rgb(0.5, 0.5, 0.5),
      opacity: 0.08,
      rotate: degrees((a * 180) / Math.PI),
    });
  }
  doc.setSubject(`Licensed to ${email} (${fmtDate(s.date)})`);
  doc.setKeywords([`licensed:${email}`]);
  return doc.save();
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export async function watermarkDocx(input: ArrayBuffer | Uint8Array, s: Stamp): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(input);
  const line = xml(stampLine(s));
  const para =
    `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="40" w:after="0"/></w:pPr>` +
    `<w:r><w:rPr><w:color w:val="737373"/><w:sz w:val="13"/><w:szCs w:val="13"/></w:rPr><w:t xml:space="preserve">${line}</w:t></w:r></w:p>`;

  const footers = Object.keys(zip.files).filter((f) => /^word\/footer\d*\.xml$/.test(f));
  for (const name of footers) {
    const x = await zip.file(name)!.async("string");
    if (x.includes("</w:ftr>")) zip.file(name, x.replace("</w:ftr>", `${para}</w:ftr>`));
  }
  if (!footers.length) {
    // No footer in this file: put the line at the top of the document instead.
    const doc = zip.file("word/document.xml");
    if (doc) {
      const x = await doc.async("string");
      zip.file("word/document.xml", x.replace(/<w:body>/, `<w:body>${para}`));
    }
  }
  const coreFile = zip.file("docProps/core.xml");
  if (coreFile) {
    // (only when the file declares the usual Dublin Core namespace)
    const core = await coreFile.async("string");
    if (!core.includes("xmlns:dc=")) return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    const desc = `<dc:description>Licensed to ${xml(s.email)} (${fmtDate(s.date)})</dc:description>`;
    zip.file(
      "docProps/core.xml",
      /<dc:description>[\s\S]*?<\/dc:description>/.test(core)
        ? core.replace(/<dc:description>[\s\S]*?<\/dc:description>/, desc)
        : core.replace("</cp:coreProperties>", `${desc}</cp:coreProperties>`),
    );
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/**
 * Free sample: the first pages of a question paper (never the answer key, which comes at the end of the file),
 * marked "FREE SAMPLE" on every page.
 */
export async function makeSamplePdf(input: ArrayBuffer | Uint8Array, opts: { pages: number; title: string; site: string }) {
  const src = await PDFDocument.load(input, { updateMetadata: false });
  const total = src.getPageCount();
  const keep = Math.max(1, Math.min(opts.pages, Math.floor(total / 3))); // at most a third of the file
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, Array.from({ length: keep }, (_, i) => i));
  const font = await out.embedFont(StandardFonts.HelveticaBold);
  const line = ascii(`FREE SAMPLE - ${opts.title} (first ${keep} pages). Full paper + answer key: ${opts.site}`);
  for (const page of pages) {
    out.addPage(page);
    const { width, height } = page.getSize();
    let size = 7;
    while (font.widthOfTextAtSize(line, size) > width - 120 && size > 4.5) size -= 0.25;
    page.drawText(line, { x: (width - font.widthOfTextAtSize(line, size)) / 2, y: height - 33, size, font, color: rgb(0.11, 0.31, 0.85) });
    const word = "SAMPLE";
    const big = 110;
    const tw = font.widthOfTextAtSize(word, big);
    const a = Math.atan2(height, width);
    page.drawText(word, {
      x: width / 2 - (Math.cos(a) * tw) / 2,
      y: height / 2 - (Math.sin(a) * tw) / 2,
      size: big,
      font,
      color: rgb(0.11, 0.31, 0.85),
      opacity: 0.07,
      rotate: degrees((a * 180) / Math.PI),
    });
  }
  out.setTitle(`${ascii(opts.title)} - Free Sample`);
  out.setProducer(opts.site);
  return { bytes: await out.save(), pages: keep, total };
}
