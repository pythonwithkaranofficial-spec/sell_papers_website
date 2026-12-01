-- ONE-STEP SETUP: paste this whole file into Supabase -> SQL Editor -> New query -> Run.
-- (Same as migrations/0001_init.sql followed by seed.sql. Safe to run more than once.)

-- BoardPrep Papers — initial schema.
-- Run in Supabase: Dashboard → SQL Editor → paste this file → Run. Then run supabase/seed.sql.

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------------ profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  phone text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------------ catalog
create table if not exists public.subjects (
  id text primary key,                     -- e.g. class-12-physics
  class_level text not null check (class_level in ('10', '12')),
  slug text not null,
  name text not null,
  code text not null,
  stream text,
  sort_order int not null default 0,
  bundle_price_paise int not null default 99900 check (bundle_price_paise >= 100),
  is_bundle_on_sale boolean not null default true,
  unique (class_level, slug)
);

create table if not exists public.papers (
  id uuid primary key default gen_random_uuid(),
  subject_id text not null references public.subjects (id) on delete cascade,
  set_no int not null check (set_no between 1 and 100),
  title text not null,                     -- "Paper 1 · Set 1"
  price_paise int not null default 4900 check (price_paise >= 100),
  is_published boolean not null default false, -- becomes true once its files are uploaded
  updated_at timestamptz not null default now(),
  unique (subject_id, set_no)
);

create table if not exists public.paper_files (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.papers (id) on delete cascade,
  kind text not null check (kind in ('docx', 'pdf', 'answer_key')),
  storage_path text not null,              -- path inside the private "papers" bucket
  file_name text not null,
  size_bytes bigint,
  uploaded_at timestamptz not null default now(),
  unique (paper_id, kind)
);

-- ------------------------------------------------------------------ commerce
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_type text not null check (item_type in ('paper', 'subject')),
  paper_id uuid references public.papers (id),
  subject_id text references public.subjects (id),
  amount_paise int not null,
  currency text not null default 'INR',
  status text not null default 'created' check (status in ('created', 'paid', 'failed')),
  razorpay_order_id text unique,
  razorpay_payment_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check ((item_type = 'paper' and paper_id is not null) or (item_type = 'subject' and subject_id is not null))
);

-- A purchase grants access either to one set (paper_id) or to a whole subject (subject_id).
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  order_id uuid references public.orders (id),
  paper_id uuid references public.papers (id),
  subject_id text references public.subjects (id),
  created_at timestamptz not null default now(),
  check (paper_id is not null or subject_id is not null)
);
create unique index if not exists purchases_user_paper on public.purchases (user_id, paper_id) where paper_id is not null;
create unique index if not exists purchases_user_subject on public.purchases (user_id, subject_id) where subject_id is not null;

create index if not exists papers_subject on public.papers (subject_id, set_no);
create index if not exists orders_user on public.orders (user_id, created_at desc);

-- ------------------------------------------------------------------ row level security
alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.papers enable row level security;
alter table public.paper_files enable row level security;
alter table public.orders enable row level security;
alter table public.purchases enable row level security;

-- catalog is public to read (file metadata only — the files themselves are in a private bucket)
drop policy if exists "subjects readable" on public.subjects;
create policy "subjects readable" on public.subjects for select using (true);
drop policy if exists "papers readable" on public.papers;
create policy "papers readable" on public.papers for select using (true);
drop policy if exists "paper files readable" on public.paper_files;
create policy "paper files readable" on public.paper_files for select using (true);

-- users read only their own profile, orders and purchases; all writes go through the server (service role)
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select using (auth.uid() = id);
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update using (auth.uid() = id)
  with check (auth.uid() = id and is_admin = (select p.is_admin from public.profiles p where p.id = auth.uid()));
drop policy if exists "own orders" on public.orders;
create policy "own orders" on public.orders for select using (auth.uid() = user_id);
drop policy if exists "own purchases" on public.purchases;
create policy "own purchases" on public.purchases for select using (auth.uid() = user_id);

-- ------------------------------------------------------------------ storage (private bucket)
insert into storage.buckets (id, name, public, file_size_limit)
values ('papers', 'papers', false, 52428800)
on conflict (id) do update set public = false;
-- No storage policies are created on purpose: only the server (service role) can read or write,
-- and buyers receive short-lived signed download links after their purchase is checked.


-- ===================== SEED =====================
-- Generated by scripts/generate-seed.mjs — placeholders for every subject and set.
-- Safe to re-run: existing rows (and your prices / publish flags) are kept.

insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-10-english-language-literature', '10', 'english-language-literature', 'English Language and Literature', '184', 'Languages', 0, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-10-hindi-a', '10', 'hindi-a', 'Hindi Course A', '002', 'Languages', 1, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-10-mathematics-standard', '10', 'mathematics-standard', 'Mathematics Standard', '041', 'Core', 2, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-10-science', '10', 'science', 'Science', '086', 'Core', 3, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-10-social-science', '10', 'social-science', 'Social Science', '087', 'Core', 4, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-10-information-technology', '10', 'information-technology', 'Information Technology', '402', 'Skill Subjects', 5, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-10-artificial-intelligence', '10', 'artificial-intelligence', 'Artificial Intelligence', '417', 'Skill Subjects', 6, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-english-core', '12', 'english-core', 'English Core', '301', 'Languages', 7, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-hindi-core', '12', 'hindi-core', 'Hindi Core', '302', 'Languages', 8, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-mathematics', '12', 'mathematics', 'Mathematics', '041', 'Science', 9, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-physics', '12', 'physics', 'Physics', '042', 'Science', 10, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-chemistry', '12', 'chemistry', 'Chemistry', '043', 'Science', 11, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-biology', '12', 'biology', 'Biology', '044', 'Science', 12, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-computer-science', '12', 'computer-science', 'Computer Science', '083', 'Science', 13, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-informatics-practices', '12', 'informatics-practices', 'Informatics Practices', '065', 'Science', 14, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-history', '12', 'history', 'History', '027', 'Humanities', 15, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-political-science', '12', 'political-science', 'Political Science', '028', 'Humanities', 16, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-geography', '12', 'geography', 'Geography', '029', 'Humanities', 17, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-accountancy', '12', 'accountancy', 'Accountancy', '055', 'Commerce', 18, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-business-studies', '12', 'business-studies', 'Business Studies', '054', 'Commerce', 19, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-physical-education', '12', 'physical-education', 'Physical Education', '048', 'Electives', 20, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;
insert into public.subjects (id, class_level, slug, name, code, stream, sort_order, bundle_price_paise) values ('class-12-fine-arts-painting', '12', 'fine-arts-painting', 'Fine Arts Painting', '049', 'Electives', 21, 99900) on conflict (id) do update set name = excluded.name, code = excluded.code, stream = excluded.stream, sort_order = excluded.sort_order;

insert into public.papers (subject_id, set_no, title, price_paise)
select s.id, n, s.name || ' Set ' || n, 4900
from public.subjects s cross join generate_series(1, 30) as n
on conflict (subject_id, set_no) do nothing;


-- ===================== GRANTS (0002) =====================
-- Table privileges (newer Supabase projects do not grant these automatically).
-- Row Level Security from 0001_init.sql still decides WHICH rows each user can see.

grant usage on schema public to anon, authenticated, service_role;

-- catalogue: anyone may read
grant select on public.subjects, public.papers, public.paper_files to anon, authenticated;

-- signed-in users: their own profile, orders and purchases (filtered by RLS)
grant select on public.profiles, public.orders, public.purchases to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

-- the server (service role) manages everything
grant all on all tables in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;

-- ------------------------------------------------------------------ coupons (also in migrations/0003_coupons.sql)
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

-- ------------------------------------------------------------------ cart + favourites (also in migrations/0004_cart_favorites.sql)
--
-- Cart: one Cashfree payment can pay for several items. Each item is still its own row in "orders"
-- (so access, reports and coupons keep working); rows paid together share the same checkout_id,
-- which is also the order id sent to Cashfree.
alter table public.orders add column if not exists checkout_id text;
create index if not exists orders_checkout on public.orders (checkout_id) where checkout_id is not null;

-- Favourites: subjects a signed-in user has saved with the heart button.
create table if not exists public.favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  subject_id text not null references public.subjects (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, subject_id)
);

alter table public.favorites enable row level security;
drop policy if exists "own favorites read" on public.favorites;
create policy "own favorites read" on public.favorites for select using (auth.uid() = user_id);
drop policy if exists "own favorites add" on public.favorites;
create policy "own favorites add" on public.favorites for insert with check (auth.uid() = user_id);
drop policy if exists "own favorites remove" on public.favorites;
create policy "own favorites remove" on public.favorites for delete using (auth.uid() = user_id);

grant select, insert, delete on public.favorites to authenticated;
grant all on public.favorites to service_role;

-- ------------------------------------------------------------------ rate limits (also in migrations/0005_rate_limits.sql)

create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;  -- no policies on purpose: server only
revoke all on public.rate_limits from anon, authenticated;
grant all on public.rate_limits to service_role;

-- Adds one hit and returns true while the key is still within its limit for the current window.
create or replace function public.rate_limit_hit(p_key text, p_window_seconds int, p_max int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  n int;
begin
  insert into public.rate_limits (key, window_start, hits) values (p_key, w, 1)
  on conflict (key, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into n;
  -- occasional clean-up of old windows
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return n <= p_max;
end
$$;

revoke all on function public.rate_limit_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, int, int) to service_role;

-- ------------------------------------------------------------------ checkout reminders (also in migrations/0006_checkout_reminders.sql)
alter table public.orders add column if not exists reminder_sent_at timestamptz;

-- Fast lookup of recent unpaid orders (admin "Unfinished checkouts" tab and the reminder job).
create index if not exists orders_unfinished on public.orders (created_at desc) where status in ('created', 'failed');

-- ------------------------------------------------------------------ checkout feedback (also in migrations/0007_checkout_feedback.sql)
create table if not exists public.checkout_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  gateway_order_id text not null,           -- Cashfree order id (single item) or cart checkout id
  reason text not null check (reason in ('payment_failed', 'see_sample', 'price', 'later', 'help', 'other')),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists checkout_feedback_order on public.checkout_feedback (gateway_order_id);

alter table public.checkout_feedback enable row level security;  -- no policies on purpose: server only
revoke all on public.checkout_feedback from anon, authenticated;
grant all on public.checkout_feedback to service_role;

-- ------------------------------------------------------------------ set packs (also in migrations/0008_set_packs.sql)
create table if not exists public.pack_prices (
  size int primary key check (size in (5, 10, 15)),
  price_paise int not null check (price_paise > 0),
  compare_paise int not null check (compare_paise >= 0),   -- the struck-through "regular" price shown next to it
  is_on_sale boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.pack_prices (size, price_paise, compare_paise) values
  (5, 13900, 24900),
  (10, 27500, 49900),
  (15, 40900, 78900)
on conflict (size) do nothing;

alter table public.pack_prices enable row level security;
drop policy if exists "pack prices are public" on public.pack_prices;
create policy "pack prices are public" on public.pack_prices for select using (true);
grant select on public.pack_prices to anon, authenticated;
grant all on public.pack_prices to service_role;

-- ------------------------------------------------------------------ combos + order pack names (also in migrations/0009_combos.sql)
alter table public.orders add column if not exists pack_id text;

create table if not exists public.combos (
  id text primary key,                         -- e.g. "class-10-all"
  title text not null,
  class_level text not null check (class_level in ('10', '12')),
  subject_ids text[] not null,
  price_paise int not null check (price_paise > 0),
  compare_paise int not null default 0 check (compare_paise >= 0),
  is_on_sale boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.combos (id, title, class_level, subject_ids, price_paise, compare_paise) values
  ('class-10-all', 'All Class 10 subjects', '10',
   array['class-10-english-language-literature','class-10-hindi-a','class-10-mathematics-standard','class-10-science',
         'class-10-social-science','class-10-information-technology','class-10-artificial-intelligence'],
   399900, 559300)
on conflict (id) do nothing;

alter table public.combos enable row level security;
drop policy if exists "combos are public" on public.combos;
create policy "combos are public" on public.combos for select using (true);
grant select on public.combos to anon, authenticated;
grant all on public.combos to service_role;
