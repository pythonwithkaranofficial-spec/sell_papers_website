-- Rate limiting (run once in Supabase → SQL Editor → New query → Run). Safe to run more than once.
--
-- Counts requests per key (e.g. "coupon:ip:<hash>") in fixed time windows, so one person can't guess coupon
-- codes, spam checkouts or bulk-download. Only the server (service role) can use it.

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
