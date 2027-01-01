-- Migration 0008: reminders (redesign step 4). Adds tables only; nothing existing is changed.
--
-- A reminder is one item with a due time and an optional repeat. Each time an occurrence is sent,
-- one row goes into reminder_sends. Its unique key makes the second send of the same occurrence fail,
-- so a reminder is never sent twice, even when two scheduler runs overlap.

-- ---------------------------------------------------------------------------
-- 1. Reminders
-- ---------------------------------------------------------------------------
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  -- The current occurrence, in UTC. Snoozing and completing move it.
  due_at timestamptz not null,
  -- The repeat rule, for example {"kind":"monthly"} or {"kind":"weekdays","days":[1,3]}.
  repeat_rule jsonb not null default '{"kind":"none"}'::jsonb
    check (jsonb_typeof(repeat_rule) = 'object' and char_length(repeat_rule::text) <= 300),
  -- The first due time of a repeat. Monthly and yearly repeats keep its day, so the 31st is not lost.
  series_start_at timestamptz,
  status text not null default 'open' check (status in ('open', 'done')),
  -- A paused reminder is never sent.
  paused boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists reminders_user_due_idx on public.reminders (user_id, due_at);

-- ---------------------------------------------------------------------------
-- 2. Send log. Only the server writes here (with the service role key).
-- ---------------------------------------------------------------------------
create table if not exists public.reminder_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  reminder_id uuid not null references public.reminders (id) on delete cascade,
  -- The occurrence that was sent (reminderRules occurrenceKey). Unique, so it is never sent twice.
  occurrence_key text not null check (char_length(occurrence_key) <= 200),
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reminder_id, occurrence_key)
);

-- ---------------------------------------------------------------------------
-- 3. updated_at triggers (same pattern as 0006)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['reminders','reminder_sends']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Row Level Security: each user sees and changes only their own rows.
-- The send log is read-only for the owner; the server writes it.
-- ---------------------------------------------------------------------------
alter table public.reminders enable row level security;
alter table public.reminders force row level security;
drop policy if exists reminders_owner_select on public.reminders;
drop policy if exists reminders_owner_insert on public.reminders;
drop policy if exists reminders_owner_update on public.reminders;
drop policy if exists reminders_owner_delete on public.reminders;
create policy reminders_owner_select on public.reminders for select to authenticated using (user_id = (select auth.uid()));
create policy reminders_owner_insert on public.reminders for insert to authenticated with check (user_id = (select auth.uid()));
create policy reminders_owner_update on public.reminders for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy reminders_owner_delete on public.reminders for delete to authenticated using (user_id = (select auth.uid()));

alter table public.reminder_sends enable row level security;
alter table public.reminder_sends force row level security;
drop policy if exists reminder_sends_owner_select on public.reminder_sends;
create policy reminder_sends_owner_select on public.reminder_sends for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. Grants. Anonymous visitors get nothing. The project does not grant table access automatically.
-- ---------------------------------------------------------------------------
revoke all on public.reminders, public.reminder_sends from anon;
grant select, insert, update, delete on public.reminders to authenticated;
grant select on public.reminder_sends to authenticated;
grant select, insert, update, delete on public.reminders, public.reminder_sends to service_role;
