-- Why buyers left a payment (run once in Supabase → SQL Editor → New query → Run). Safe to run more than once.
--
-- When someone closes the Cashfree window without paying, the website asks one optional question.
-- Answers show in /admin → Unfinished checkouts. Only the server (service role) can read or write this table.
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
