-- Combos + clearer order names (run once in Supabase → SQL Editor → New query → Run). Safe to run more than once.
--
-- 1) orders.pack_id remembers which set pack or combo an order line came from (e.g. "class-10-science:6-10" or
--    "class-10-all"), so /admin can show "Science — Sets 6–10 (5-set pack)" instead of "Cart (5 items)".
-- 2) combos: several subject bundles sold together at one price, e.g. "All Class 10 subjects".
--    Buying a combo unlocks every subject in it (one bundle purchase per subject). Editable in /admin → Prices.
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
