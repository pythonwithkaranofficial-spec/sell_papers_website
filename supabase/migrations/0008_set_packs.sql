-- Set packs (run once in Supabase → SQL Editor → New query → Run). Safe to run more than once.
--
-- Besides single sets and the 30-set bundle, every subject can be bought in packs of consecutive sets:
-- 5 sets (1–5, 6–10 … 26–30), 10 sets (1–10, 11–20, 21–30) and 15 sets (1–15, 16–30).
-- One price per pack size, the same for every subject; editable in /admin → Prices.
-- A pack purchase unlocks each of its sets individually (normal rows in purchases).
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
