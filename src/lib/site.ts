// Site-wide settings. Change the brand name, contact details and default prices here
// (prices can also be changed per set / per subject from the admin panel once Supabase is connected).
export const site = {
  // Brand name everywhere (header, tab titles, Google, emails). Fixed here on purpose so no setting can change it.
  name: "CBSE Board Practise Papers",
  tagline: "CBSE 2026-27 practice papers, built on the official pattern",
  description:
    "Premium CBSE Class 10 and Class 12 practice papers for session 2026-27 — 30 sets per subject, each following the official CBSE Sample Question Paper pattern, with complete answer keys and marking schemes.",
  // Trailing slashes are removed so links never come out as "https://site//page".
  url: (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").trim().replace(/\/+$/, ""),
  session: "2026-27",
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@example.com",
  supportPhone: process.env.NEXT_PUBLIC_SUPPORT_PHONE || "+91 00000 00000",
  businessName: process.env.NEXT_PUBLIC_BUSINESS_NAME || "BoardPrep Papers",
  businessAddress: process.env.NEXT_PUBLIC_BUSINESS_ADDRESS || "Your registered business address, City, State, PIN",
};

/** Default prices in paise (₹1 = 100 paise). Used for placeholders and when seeding the database. */
export const defaultPrices = {
  setPaise: 2900, // one set (question paper Word + PDF with answer key)
  subjectBundlePaise: 79900, // all 30 sets of one subject
};

/**
 * "Regular" bundle price shown struck through next to the real bundle price (e.g. ~~₹1,599~~ ₹799).
 * Only shown when it is higher than the actual bundle price. Change it here.
 */
export const BUNDLE_COMPARE_PAISE = 159900;

/** "Regular" single-set price shown struck through next to the real set price (e.g. ~~₹49~~ ₹29). Keep the saving % below the packs' (bigger = better value). */
export const SET_COMPARE_PAISE = 4900;

export const SETS_PER_SUBJECT = 30;

export function formatINR(paise: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
  }).format(paise / 100);
}

/** WhatsApp chat link to the support number (Indian 10-digit numbers get the 91 country code), with a first message. */
export function whatsappLink(text = `Hi! I have a question about ${site.name}.`) {
  const digits = site.supportPhone.replace(/\D/g, "");
  const number = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
