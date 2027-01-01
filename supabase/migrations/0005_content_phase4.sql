-- Mission Me, migration 5: the complete Content module (Phase 4).
-- Adds the content board, platform versions of one idea, production steps that become Plan tasks,
-- templates, the performance log, a weekly posting target and private cover photos.
-- Nothing is removed. Existing tasks keep working.
-- Run after 0001 to 0004.
-- Safe to run again: each step checks whether it is already in place.

-- ---------------------------------------------------------------------------
-- Templates: a reusable checklist with a default format and topic.
-- ---------------------------------------------------------------------------
create table if not exists public.content_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  format text not null default 'reel' check (format in ('reel','post','story','short','long_video')),
  topic text not null default '' check (char_length(topic) <= 80),
  -- The checklist: a JSON array of objects with a title and lead_days (days before publishing).
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and case when jsonb_typeof(steps) = 'array' then jsonb_array_length(steps) <= 30 else false end),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_templates_user_idx on public.content_templates (user_id, deleted_at);

-- ---------------------------------------------------------------------------
-- Ideas on the board. Each card has a stage, and its fields hold the whole production and publishing copy.
-- ---------------------------------------------------------------------------
create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  stage text not null default 'idea' check (stage in ('idea','script','shoot','edit','ready','posted')),
  -- Order within the stage column, counted from 0 at the top.
  sort_order integer not null default 0 check (sort_order >= 0),
  format text not null default 'reel' check (format in ('reel','post','story','short','long_video')),
  topic text not null default '' check (char_length(topic) <= 80),
  -- The main publish date. Production steps are counted back from it.
  publish_date date,
  hook text not null default '' check (char_length(hook) <= 500),
  script text not null default '' check (char_length(script) <= 10000),
  shot_list text not null default '' check (char_length(shot_list) <= 5000),
  caption text not null default '' check (char_length(caption) <= 2200),
  hashtags text not null default '' check (char_length(hashtags) <= 500),
  publish_title text not null default '' check (char_length(publish_title) <= 200),
  description text not null default '' check (char_length(description) <= 5000),
  reference_links text not null default '' check (char_length(reference_links) <= 2000),
  -- Thumbnail or cover: a path in the private content-covers bucket.
  cover_path text check (cover_path is null or char_length(cover_path) <= 300),
  template_id uuid references public.content_templates (id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_items_user_stage_idx on public.content_items (user_id, stage, sort_order);
create index if not exists content_items_user_date_idx on public.content_items (user_id, publish_date);

-- ---------------------------------------------------------------------------
-- Platform versions of one idea. Each version is one post, with its own date.
-- ---------------------------------------------------------------------------
create table if not exists public.content_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.content_items (id) on delete cascade,
  format text not null check (format in ('reel','post','story','short','long_video')),
  publish_date date,
  status text not null default 'planned' check (status in ('planned','posted')),
  posted_on date,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_versions_user_item_idx on public.content_versions (user_id, item_id);
create index if not exists content_versions_user_date_idx on public.content_versions (user_id, publish_date);

-- ---------------------------------------------------------------------------
-- Production steps. Each step is also a task in Plan. The task holds the date and the done state while it exists.
-- ---------------------------------------------------------------------------
create table if not exists public.content_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.content_items (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  lead_days integer not null default 0 check (lead_days between 0 and 60),
  sort_order integer not null default 0 check (sort_order >= 0),
  -- The Plan task for this step. Null when the task was removed from Plan.
  task_id uuid references public.tasks (id) on delete set null,
  -- The done state, used only while the step has no task.
  done boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_steps_user_item_idx on public.content_steps (user_id, item_id);
create index if not exists content_steps_task_idx on public.content_steps (task_id);

-- ---------------------------------------------------------------------------
-- The performance log: one row for each post, with what it did.
-- ---------------------------------------------------------------------------
create table if not exists public.content_performance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid references public.content_items (id) on delete set null,
  version_id uuid references public.content_versions (id) on delete set null,
  format text not null check (format in ('reel','post','story','short','long_video')),
  topic text not null default '' check (char_length(topic) <= 80),
  posted_on date not null,
  views bigint not null default 0 check (views >= 0),
  likes bigint not null default 0 check (likes >= 0),
  comments bigint not null default 0 check (comments >= 0),
  saves bigint not null default 0 check (saves >= 0),
  followers_gained integer not null default 0,
  note text not null default '' check (char_length(note) <= 300),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_performance_user_idx on public.content_performance (user_id, posted_on);

-- ---------------------------------------------------------------------------
-- One row for each user: how many posts a week they aim for.
-- ---------------------------------------------------------------------------
create table if not exists public.content_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  posts_per_week smallint not null default 3 check (posts_per_week between 1 and 14),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Owner checks. A row may only point at rows that belong to the same user.
-- ---------------------------------------------------------------------------
create or replace function public.check_content_owner()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- A link is checked only when it is new or changed. When an idea is deleted, the database
  -- clears links in other rows, and that clearing must not be refused.
  if tg_table_name = 'content_items' then
    if new.template_id is not null and (tg_op = 'INSERT' or new.template_id is distinct from old.template_id) and not exists (
      select 1 from public.content_templates t where t.id = new.template_id and t.user_id = new.user_id
    ) then
      raise exception 'template does not belong to this user';
    end if;
  elsif tg_table_name = 'content_versions' then
    if (tg_op = 'INSERT' or new.item_id is distinct from old.item_id) and not exists (
      select 1 from public.content_items i where i.id = new.item_id and i.user_id = new.user_id
    ) then
      raise exception 'idea does not belong to this user';
    end if;
  elsif tg_table_name = 'content_steps' then
    if (tg_op = 'INSERT' or new.item_id is distinct from old.item_id) and not exists (
      select 1 from public.content_items i where i.id = new.item_id and i.user_id = new.user_id
    ) then
      raise exception 'idea does not belong to this user';
    end if;
    if new.task_id is not null and (tg_op = 'INSERT' or new.task_id is distinct from old.task_id) and not exists (
      select 1 from public.tasks t where t.id = new.task_id and t.user_id = new.user_id
    ) then
      raise exception 'task does not belong to this user';
    end if;
  elsif tg_table_name = 'content_performance' then
    if new.item_id is not null and (tg_op = 'INSERT' or new.item_id is distinct from old.item_id) and not exists (
      select 1 from public.content_items i where i.id = new.item_id and i.user_id = new.user_id
    ) then
      raise exception 'idea does not belong to this user';
    end if;
    if new.version_id is not null and (tg_op = 'INSERT' or new.version_id is distinct from old.version_id) and not exists (
      select 1 from public.content_versions v where v.id = new.version_id and v.user_id = new.user_id
    ) then
      raise exception 'version does not belong to this user';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists content_items_check_owner on public.content_items;
create trigger content_items_check_owner before insert or update of template_id on public.content_items
  for each row execute function public.check_content_owner();
drop trigger if exists content_versions_check_owner on public.content_versions;
create trigger content_versions_check_owner before insert or update of item_id on public.content_versions
  for each row execute function public.check_content_owner();
drop trigger if exists content_steps_check_owner on public.content_steps;
create trigger content_steps_check_owner before insert or update of item_id, task_id on public.content_steps
  for each row execute function public.check_content_owner();
drop trigger if exists content_performance_check_owner on public.content_performance;
create trigger content_performance_check_owner before insert or update of item_id, version_id on public.content_performance
  for each row execute function public.check_content_owner();

-- ---------------------------------------------------------------------------
-- updated_at triggers for the new tables
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['content_templates','content_items','content_versions','content_steps','content_performance','content_settings']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security: each user sees and changes only their own rows
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['content_templates','content_items','content_versions','content_steps','content_performance','content_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_owner_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_owner_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_owner_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_owner_delete', t);
  end loop;
end;
$$;

-- Anonymous visitors get nothing from the new tables.
revoke all on public.content_templates, public.content_items, public.content_versions, public.content_steps,
  public.content_performance, public.content_settings from anon;

-- Table access. This project does not grant it automatically, so it is granted here.
grant select, insert, update, delete on public.content_templates, public.content_items, public.content_versions,
  public.content_steps, public.content_performance, public.content_settings to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Cover photos: a private bucket. Each user can reach only their own folder, named by their user id.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('content-covers', 'content-covers', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists covers_owner_select on storage.objects;
drop policy if exists covers_owner_insert on storage.objects;
drop policy if exists covers_owner_update on storage.objects;
drop policy if exists covers_owner_delete on storage.objects;
create policy covers_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'content-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy covers_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'content-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy covers_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'content-covers' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'content-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy covers_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'content-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
