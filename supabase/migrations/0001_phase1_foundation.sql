-- Mission Me, Phase 1 schema.
-- Every table has user_id, created_at, updated_at and Row Level Security.
-- A user can read and write only rows where user_id = their own auth id.
-- Money is stored as whole paise (bigint). Timestamps are UTC (timestamptz).

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Template for each table: created_at, updated_at, RLS owner policies, updated_at trigger.
-- Applied per table below.

-- ---------------------------------------------------------------------------
-- profiles: one row per user, settings and targets from onboarding
-- ---------------------------------------------------------------------------
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  timezone text not null default 'Asia/Kolkata',
  day_end_time time not null default '03:00',
  wake_time time,
  sleep_time time,
  debrief_time time not null default '21:30',
  life_areas text[] not null default array['Work','Money','Health','Personal'],
  disabled_modules text[] not null default '{}',
  monthly_income_paise bigint check (monthly_income_paise is null or monthly_income_paise >= 0),
  savings_target_paise bigint not null default 0 check (savings_target_paise >= 0),
  fixed_bills_paise bigint not null default 0 check (fixed_bills_paise >= 0),
  water_target_ml integer not null default 2500 check (water_target_ml between 100 and 10000),
  sleep_target_minutes integer not null default 480 check (sleep_target_minutes between 60 and 1440),
  movement_target_minutes integer not null default 30 check (movement_target_minutes between 0 and 600),
  theme text not null default 'system' check (theme in ('system','light','dark')),
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- habits and their daily logs
-- ---------------------------------------------------------------------------
create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  frequency text not null default 'daily' check (frequency in ('daily','weekly','times_per_week')),
  times_per_week smallint check (times_per_week is null or times_per_week between 1 and 7),
  life_area text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  habit_id uuid not null references public.habits (id) on delete cascade,
  log_date date not null,
  done boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (habit_id, log_date)
);

-- ---------------------------------------------------------------------------
-- tasks (also used for missions, inbox items, and repeating tasks)
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  notes text not null default '' check (char_length(notes) <= 5000),
  life_area text,
  priority smallint not null default 2 check (priority between 1 and 3),
  -- Date the task is planned for. null = inbox (no date).
  planned_date date,
  planned_time time,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes >= 0),
  -- Missions: the day this task was chosen as a top-3 mission.
  mission_date date,
  move_count integer not null default 0 check (move_count >= 0),
  -- Repeat rule. kind: none | daily | weekly | monthly | every_days
  repeat_kind text not null default 'none' check (repeat_kind in ('none','daily','weekly','monthly','every_days')),
  repeat_days smallint[] not null default '{}',   -- weekly: 0 = Mon ... 6 = Sun
  repeat_interval smallint check (repeat_interval is null or repeat_interval between 2 and 365),
  repeat_day smallint check (repeat_day is null or repeat_day between 1 and 31),
  status text not null default 'open' check (status in ('open','done')),
  completed_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tasks_done_has_time check ((status = 'done') = (completed_at is not null))
);
create index tasks_user_planned_idx on public.tasks (user_id, planned_date);
create index tasks_user_mission_idx on public.tasks (user_id, mission_date);

-- ---------------------------------------------------------------------------
-- work log (includes focus-timer sessions)
-- ---------------------------------------------------------------------------
create table public.work_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  log_date date not null,
  what text not null check (char_length(what) between 1 and 300),
  project text not null default '' check (char_length(project) <= 120),
  minutes integer check (minutes is null or minutes between 0 and 1440),
  result text not null default '' check (char_length(result) <= 500),
  source text not null default 'manual' check (source in ('manual','focus')),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index work_logs_user_date_idx on public.work_logs (user_id, log_date);

-- ---------------------------------------------------------------------------
-- money entries, in whole paise. Transfers are a later phase.
-- kind: expense | income | no_spend (a confirmed "no spend" day, amount 0)
-- ---------------------------------------------------------------------------
create table public.money_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_date date not null,
  kind text not null check (kind in ('expense','income','no_spend')),
  amount_paise bigint not null check (amount_paise >= 0),
  category text not null default 'Other' check (char_length(category) <= 40),
  payment_mode text check (payment_mode is null or payment_mode in ('UPI','Cash','Card','Bank','Wallet')),
  note text not null default '' check (char_length(note) <= 300),
  -- Spending that counts against safe to spend (expenses, not income).
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint money_amount_rule check (
    (kind = 'no_spend' and amount_paise = 0) or (kind in ('expense','income') and amount_paise > 0)
  )
);
create index money_entries_user_date_idx on public.money_entries (user_id, entry_date);

-- ---------------------------------------------------------------------------
-- health logs. kind: sleep (minutes) | water (ml) | workout (minutes) | mood (1-5) | energy (1-5)
-- ---------------------------------------------------------------------------
create table public.health_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  log_date date not null,
  kind text not null check (kind in ('sleep','water','workout','mood','energy')),
  value integer check (value is null or (value >= 0 and value <= 100000)),
  title text not null default '' check (char_length(title) <= 120),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint health_value_rule check (
    (kind = 'workout') or value is not null
  ),
  constraint health_scale check (
    (kind in ('mood','energy') and value between 1 and 5) or kind not in ('mood','energy')
  )
);
create index health_logs_user_date_idx on public.health_logs (user_id, log_date);
-- Workout value may be null: the user logged a workout without a duration.
-- Sleep, mood and energy are one value per day: a new entry replaces the old one.
create unique index health_logs_one_per_day on public.health_logs (user_id, log_date, kind)
  where kind in ('sleep','mood','energy') and deleted_at is null;

-- ---------------------------------------------------------------------------
-- day states: rest day flag
-- ---------------------------------------------------------------------------
create table public.day_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  state_date date not null,
  rest_day boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, state_date)
);

-- ---------------------------------------------------------------------------
-- debriefs: one per day. The score is saved so it does not change later.
-- ---------------------------------------------------------------------------
create table public.debriefs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  debrief_date date not null,
  mood smallint check (mood is null or mood between 1 and 5),
  energy smallint check (energy is null or energy between 1 and 5),
  note text not null default '' check (char_length(note) <= 1000),
  score smallint check (score is null or score between 0 and 100),
  score_breakdown jsonb not null default '[]'::jsonb,
  feedback jsonb not null default '{}'::jsonb,
  constellation jsonb not null default '[]'::jsonb,
  completed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, debrief_date)
);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['profiles','habits','habit_logs','tasks','work_logs','money_entries','health_logs','day_states','debriefs']
  loop
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security: owner-only access on every table
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['profiles','habits','habit_logs','tasks','work_logs','money_entries','health_logs','day_states','debriefs']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_owner_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_owner_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_owner_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_owner_delete', t);
  end loop;
end;
$$;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;

-- habit_logs must point at a habit owned by the same user.
create or replace function public.check_habit_owner()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from public.habits h where h.id = new.habit_id and h.user_id = new.user_id) then
    raise exception 'habit does not belong to this user';
  end if;
  return new;
end;
$$;

create trigger habit_logs_check_owner before insert or update on public.habit_logs
  for each row execute function public.check_habit_owner();

-- ---------------------------------------------------------------------------
-- Every new sign-up gets a profile row (onboarding fills it in).
-- Runs as the table owner so it works before the user has a session.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
