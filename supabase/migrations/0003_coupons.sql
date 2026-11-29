-- Coupon codes (run once in Supabase → SQL Editor → New query → Run). Safe to run more than once.
--
-- Admins create codes in /admin → Coupons. Customers enter a code on a subject page before paying;
-- the server checks it and charges the discounted price. Only the server (service role) can read or change coupons.

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                                   -- stored in UPPER CASE, e.g. BOARD20
  description text,
  discount_type text not null check (discount_type in ('percent', 'flat')),
  discount_value int not null check (discount_value > 0),     -- percent (1–90) or flat amount in paise
  applies_to text not null default 'all' check (applies_to in ('all', 'sets', 'bundles')),
  class_level text check (class_level in ('10', '12')),       -- null = both classes
  subject_ids text[],                                          -- null or empty = every subject
  min_amount_paise int not null default 0,
  max_uses int check (max_uses is null or max_uses > 0),       -- total paid uses allowed (null = unlimited)
  per_user_limit int not null default 1 check (per_user_limit > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.orders add column if not exists coupon_id uuid references public.coupons (id) on delete set null;
alter table public.orders add column if not exists coupon_code text;
alter table public.orders add column if not exists discount_paise int not null default 0;
alter table public.orders add column if not exists list_amount_paise int;  -- price before the coupon

create index if not exists orders_coupon on public.orders (coupon_id) where coupon_id is not null;

alter table public.coupons enable row level security;  -- no policies on purpose: server only
grant all on public.coupons to service_role;
