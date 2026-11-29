-- Unfinished checkout reminders (run once in Supabase → SQL Editor → New query → Run). Safe to run more than once.
--
-- When a buyer starts paying but doesn't finish, the website emails them ONE reminder about two hours later.
-- reminder_sent_at records that, so nobody is ever reminded twice about the same order.
alter table public.orders add column if not exists reminder_sent_at timestamptz;

-- Fast lookup of recent unpaid orders (admin "Unfinished checkouts" tab and the reminder job).
create index if not exists orders_unfinished on public.orders (created_at desc) where status in ('created', 'failed');
