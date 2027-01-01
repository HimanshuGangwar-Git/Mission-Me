-- Mission Me, migration 3: Phase 2 tables and settings.
-- Adds to existing tables only; nothing is removed or renamed.
-- Every new table has Row Level Security (owner only) and explicit grants.
-- Run after 0001 and 0002.
-- Safe to run again: each step checks whether it is already in place.

-- ---------------------------------------------------------------------------
-- Settings on profiles
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists ai_feedback_enabled boolean not null default false,
  add column if not exists ai_journal_on boolean not null default false,
  add column if not exists ai_money_on boolean not null default false,
  add column if not exists ai_monthly_limit integer not null default 30 check (ai_monthly_limit between 0 and 1000),
  add column if not exists reminders_on boolean not null default false,
  add column if not exists reminder_morning_on boolean not null default true,
  add column if not exists reminder_tasks_on boolean not null default true,
  add column if not exists reminder_habits_on boolean not null default true,
  add column if not exists reminder_debrief_on boolean not null default true,
  add column if not exists reminder_morning_time time not null default '07:30',
  add column if not exists reminder_tasks_time time not null default '09:00',
  add column if not exists reminder_habits_time time not null default '20:00',
  add column if not exists reminder_quiet_start time not null default '22:00',
  add column if not exists reminder_quiet_end time not null default '07:00',
  add column if not exists reminder_daily_max smallint not null default 3 check (reminder_daily_max between 0 and 10);

-- ---------------------------------------------------------------------------
-- AI usage: calls to Claude per calendar month, for the monthly limit
-- ---------------------------------------------------------------------------
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  usage_month date not null,
  calls integer not null default 0 check (calls >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_month)
);

-- ---------------------------------------------------------------------------
-- Push subscriptions: one row per device that allowed notifications
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 2000),
  p256dh text not null check (char_length(p256dh) <= 300),
  auth text not null check (char_length(auth) <= 300),
  user_agent text not null default '' check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Reminder log: what was sent, so no reminder is sent twice and the daily maximum holds
-- ---------------------------------------------------------------------------
create table if not exists public.reminder_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  reminder_date date not null,
  kind text not null check (kind in ('morning','tasks','habits','debrief')),
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, reminder_date, kind)
);

-- ---------------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  life_area text,
  status text not null default 'active' check (status in ('active','paused','done')),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Goals: yearly goal → monthly milestone → weekly step. Tasks link to a goal.
-- ---------------------------------------------------------------------------
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  parent_id uuid references public.goals (id) on delete cascade,
  level text not null check (level in ('yearly','monthly','weekly')),
  title text not null check (char_length(title) between 1 and 200),
  target_date date,
  status text not null default 'active' check (status in ('active','done')),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists goals_user_parent_idx on public.goals (user_id, parent_id);

-- A goal's parent must belong to the same user, and the levels must step down: yearly → monthly → weekly.
create or replace function public.check_goal_parent()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  parent_level text;
begin
  if new.parent_id is null then
    return new;
  end if;
  select g.level into parent_level from public.goals g where g.id = new.parent_id and g.user_id = new.user_id;
  if parent_level is null then
    raise exception 'parent goal does not belong to this user';
  end if;
  if not ((parent_level = 'yearly' and new.level = 'monthly') or (parent_level = 'monthly' and new.level = 'weekly')) then
    raise exception 'a % goal cannot sit under a % goal', new.level, parent_level;
  end if;
  return new;
end;
$$;

drop trigger if exists goals_check_parent on public.goals;
create trigger goals_check_parent before insert or update on public.goals
  for each row execute function public.check_goal_parent();

-- ---------------------------------------------------------------------------
-- Tasks can belong to a project and a goal. Both must belong to the same user.
-- ---------------------------------------------------------------------------
alter table public.tasks
  add column if not exists project_id uuid references public.projects (id) on delete set null,
  add column if not exists goal_id uuid references public.goals (id) on delete set null;
create index if not exists tasks_user_project_idx on public.tasks (user_id, project_id);
create index if not exists tasks_user_goal_idx on public.tasks (user_id, goal_id);

create or replace function public.check_task_links()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.project_id is not null and not exists (
    select 1 from public.projects p where p.id = new.project_id and p.user_id = new.user_id
  ) then
    raise exception 'project does not belong to this user';
  end if;
  if new.goal_id is not null and not exists (
    select 1 from public.goals g where g.id = new.goal_id and g.user_id = new.user_id
  ) then
    raise exception 'goal does not belong to this user';
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_check_links on public.tasks;
create trigger tasks_check_links before insert or update of project_id, goal_id on public.tasks
  for each row execute function public.check_task_links();

-- ---------------------------------------------------------------------------
-- updated_at triggers for the new tables
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['ai_usage','push_subscriptions','reminder_log','projects','goals']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security: each user sees only their own rows
-- ---------------------------------------------------------------------------
-- ai_usage and reminder_log are read-only for the owner. The server writes them with the
-- service role, so the monthly AI count cannot be reset from the browser.
do $$
declare
  t text;
begin
  foreach t in array array['ai_usage','reminder_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_owner_select', t);
  end loop;
end;
$$;

-- The owner reads and writes these: their devices, projects and goals.
do $$
declare
  t text;
begin
  foreach t in array array['push_subscriptions','projects','goals']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_owner_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_owner_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_owner_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_owner_delete', t);
  end loop;
end;
$$;

-- Anonymous visitors get nothing from the new tables.
revoke all on public.ai_usage, public.push_subscriptions, public.reminder_log, public.projects, public.goals from anon;

-- Table access. This project does not grant it automatically, so it is granted here.
grant select on public.ai_usage, public.reminder_log to authenticated;
grant select, insert, update, delete on public.push_subscriptions, public.projects, public.goals to authenticated;
-- The server (AI route and reminder job) runs as the service role. It writes ai_usage and reminder_log,
-- and the reminder job reads each user's tasks and habits to decide what to say.
grant select, insert, update, delete on all tables in schema public to service_role;
