-- Mission Me, migration 7: the Calendar (redesign step 3).
-- Adds calendar_events and calendar_exceptions, and one profile setting for the public holiday layer.
-- Nothing is removed or changed. Run after 0001 to 0006. Safe to run again: each step checks whether it is already in place.

-- ---------------------------------------------------------------------------
-- 1. Profile setting: show public holidays on the calendar. On by default.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists show_holidays boolean not null default true;

-- ---------------------------------------------------------------------------
-- 2. Calendar events. Times are UTC timestamps. An all-day event starts at local midnight of its first day and
--    ends at local midnight after its last day (exclusive), as in ICS.
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  place text not null default '' check (char_length(place) <= 200),
  notes text not null default '' check (char_length(notes) <= 2000),
  -- The life area the user picked from their Settings list, or null. It gives the event its colour.
  life_area text check (life_area is null or char_length(life_area) <= 40),
  -- {"kind": "daily" | "weekly" | "monthly" | "yearly", "interval": 1 to 366, "weekdays": [0 to 6]}, or null for no repeat.
  repeat jsonb check (repeat is null or jsonb_typeof(repeat) = 'object'),
  -- The last instant a repeating event may start (the end of its last local day). Null means no end.
  repeat_until timestamptz,
  -- Minutes before the start when a reminder should fire (0 = at the time). Null means no reminder.
  reminder_minutes integer check (reminder_minutes is null or reminder_minutes between 0 and 10080),
  -- The ICS UID. It is never reused, so importing the same file again adds nothing.
  ics_uid text check (ics_uid is null or char_length(ics_uid) <= 300),
  -- The id of the first event of the series. Events split from a series, and one-off changes to one occurrence, carry it.
  series_id uuid,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_events_end_check check (ends_at is null or ends_at >= starts_at),
  constraint calendar_events_until_check check (repeat is not null or repeat_until is null)
);
create index if not exists calendar_events_user_start_idx on public.calendar_events (user_id, starts_at);
-- One ICS UID per user, counting deleted events too, so a file imported twice cannot add copies.
create unique index if not exists calendar_events_ics_uid_idx on public.calendar_events (user_id, ics_uid) where ics_uid is not null;

drop trigger if exists calendar_events_set_updated_at on public.calendar_events;
create trigger calendar_events_set_updated_at before update on public.calendar_events
  for each row execute function public.set_updated_at();

alter table public.calendar_events enable row level security;
alter table public.calendar_events force row level security;
drop policy if exists calendar_events_owner_select on public.calendar_events;
create policy calendar_events_owner_select on public.calendar_events for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists calendar_events_owner_insert on public.calendar_events;
create policy calendar_events_owner_insert on public.calendar_events for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists calendar_events_owner_update on public.calendar_events;
create policy calendar_events_owner_update on public.calendar_events for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists calendar_events_owner_delete on public.calendar_events;
create policy calendar_events_owner_delete on public.calendar_events for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. Exceptions: one occurrence of a repeating event that is removed from the series ('skip').
--    'override' is kept for a change stored on the series row itself. The app writes 'skip' today and
--    stores a changed occurrence as its own one-off event.
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_exceptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event_id uuid not null references public.calendar_events (id) on delete cascade,
  -- The start instant of the occurrence this exception changes.
  occurrence_start timestamptz not null,
  kind text not null check (kind in ('skip', 'override')),
  override jsonb check (override is null or jsonb_typeof(override) = 'object'),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists calendar_exceptions_user_idx on public.calendar_exceptions (user_id);
-- At most one live exception for each occurrence of an event. Deleted ones do not count, so an undo can be redone.
create unique index if not exists calendar_exceptions_live_idx on public.calendar_exceptions (event_id, occurrence_start) where deleted_at is null;

-- An exception may only point at an event that belongs to the same user.
create or replace function public.check_calendar_owner()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (tg_op = 'INSERT' or new.event_id is distinct from old.event_id) and not exists (
    select 1 from public.calendar_events e where e.id = new.event_id and e.user_id = new.user_id
  ) then
    raise exception 'calendar event does not belong to this user';
  end if;
  return new;
end;
$$;

drop trigger if exists calendar_exceptions_check_owner on public.calendar_exceptions;
create trigger calendar_exceptions_check_owner before insert or update of event_id on public.calendar_exceptions
  for each row execute function public.check_calendar_owner();

drop trigger if exists calendar_exceptions_set_updated_at on public.calendar_exceptions;
create trigger calendar_exceptions_set_updated_at before update on public.calendar_exceptions
  for each row execute function public.set_updated_at();

alter table public.calendar_exceptions enable row level security;
alter table public.calendar_exceptions force row level security;
drop policy if exists calendar_exceptions_owner_select on public.calendar_exceptions;
create policy calendar_exceptions_owner_select on public.calendar_exceptions for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists calendar_exceptions_owner_insert on public.calendar_exceptions;
create policy calendar_exceptions_owner_insert on public.calendar_exceptions for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists calendar_exceptions_owner_update on public.calendar_exceptions;
create policy calendar_exceptions_owner_update on public.calendar_exceptions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists calendar_exceptions_owner_delete on public.calendar_exceptions;
create policy calendar_exceptions_owner_delete on public.calendar_exceptions for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Table access. Anonymous visitors get nothing. Signed-in users get only their own rows (policies above).
-- ---------------------------------------------------------------------------
revoke all on public.calendar_events, public.calendar_exceptions from anon;
grant select, insert, update, delete on public.calendar_events, public.calendar_exceptions to authenticated;
grant select, insert, update, delete on public.calendar_events, public.calendar_exceptions to service_role;
