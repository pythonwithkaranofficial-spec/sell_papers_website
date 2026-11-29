# CBSE Board Practise Papers — CBSE 2026-27 practice paper store

Live: **https://buycbsepapers.vercel.app**

A store for CBSE Class 10 and Class 12 practice papers: 22 subjects × 30 sets, each sold as a **Word file (question
paper)** and a **PDF (question paper + answer key)**, singly or as a whole-subject bundle.

- **Next.js 16** (App Router, TypeScript, Tailwind CSS 4) on **Vercel** (region `bom1`)
- **Supabase**: sign-in (password, email code, reset), Postgres, private file storage
- **Cashfree**: payments (UPI, cards, net banking, wallets)
- **Brevo**: emails (sign-in codes via Supabase SMTP; order confirmations and checkout reminders via API)

The full owner's guide is `../PROJECT_GUIDE.md` (outside this repo).

## Pages and routes

| Route | What it is |
|---|---|
| `/` | Home (store front) |
| `/papers`, `/classes/10`, `/classes/12` | Subject listings |
| `/classes/[level]/[subject]` | Product page: bundle buy box, 30 set cards, free 2-page sample. **Pre-built** (refreshed every 60 s); what the visitor owns loads in the browser from `/api/owned` |
| `/cart` | Cart: several sets/bundles, coupon, one Cashfree payment. `/cart?add=…` refills it (reminder emails) |
| `/favourites` | Saved subjects (per account) |
| `/login`, `/reset-password` | Sign-in, sign-up, email code, password reset |
| `/account` | "My papers": downloads (watermarked with the buyer's email) |
| `/admin` | Dashboard, Payments, **Unfinished checkouts**, Customers, Prices (bulk), Coupons, Papers & files, Customer access, Admins |
| `/about`, `/contact`, `/terms`, `/privacy`, `/refund-policy`, `/delivery-policy` | Info and policy pages (all sales final) |
| `POST /api/checkout` | Single set / bundle → Cashfree order (price from the DB, coupon re-checked) |
| `POST /api/cart/quote`, `/api/cart/checkout` | Cart prices; one Cashfree order for the whole cart |
| `POST /api/checkout/verify` | After the Cashfree window: asks Cashfree if PAID, then unlocks |
| `POST /api/cashfree/webhook` | Signed Cashfree events: success → unlock, failed → mark, full refund → remove access |
| `GET/POST /api/cron/payments` | Secret-protected safety net: re-checks unpaid orders with Cashfree, sends checkout reminders |
| `GET /api/download` | Ownership check → file stamped with the buyer's email |
| `GET /api/sample` | Free 2-page sample (question paper only), CDN-cached |
| `POST /api/coupon`, `/api/favourites`, `GET /api/owned` | Coupon check, favourites, ownership for pre-built pages |
| `POST /api/admin` | Admin actions (uploads, prices, coupons, access, admins) |

## Database migrations (Supabase → SQL Editor)

`supabase/setup.sql` contains everything; the individual steps are in `supabase/migrations/`:
`0001_init`, `0002_grants`, `0003_coupons`, `0004_cart_favorites`, `0005_rate_limits`, `0006_checkout_reminders`.
All are safe to run again.

## Environment

See `.env.example`. Never commit real keys — this repository is **public**. On Vercel, set them under
Project → Settings → Environment Variables (Production). Local development uses Cashfree **sandbox** keys;
Vercel uses **live** keys.

## Scheduled jobs

- `.github/workflows/payment-check.yml`: every 15 minutes (needs the `CRON_SECRET` repository secret).
- `vercel.json` cron: daily at 03:00 IST as a backup.
- My papers also re-checks the buyer's own unpaid orders.

## How purchases are protected

- Prices always come from the database on the server; coupons are re-checked at checkout.
- Access is granted only after Cashfree's servers confirm PAID (verify route, signed webhook or the checker).
- Files live in **private** buckets; downloads check ownership and stamp the buyer's email on every page.
- Rate limits (Supabase function) on coupon checks, checkout, downloads, samples and favourites.

## Local development

```bash
npm install
cp .env.example .env.local   # fill in keys (placeholder mode works without them)
npm run dev                  # or: npx next build && npx next start -p 3100
```

Linking files uploaded straight into Storage buckets (names like `Mathematics_Standard_Set_7.pdf`):

```bash
node --env-file=.env.local scripts/sync-papers.mjs           # dry run
node --env-file=.env.local scripts/sync-papers.mjs --apply   # link files, put sets on sale
```
