-- Cart checkout + favourites (run once in Supabase → SQL Editor → New query → Run). Safe to run more than once.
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
