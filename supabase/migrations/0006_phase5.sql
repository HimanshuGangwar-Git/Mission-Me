-- Mission Me, migration 6: Phase 5.
-- Adds the complete Health module (steps, weight, meals with photos, medicines, appointments),
-- Journal, Learning, People, and Home & Documents, and private buckets for their photos and files.
-- Nothing is removed. Existing health logs keep working.
-- Run after 0001 to 0005.
-- Safe to run again: each step checks whether it is already in place.

-- ---------------------------------------------------------------------------
-- 1. Health logs: new kinds (steps, weight, meal), meal photos, and a source column for a future health-platform link
-- ---------------------------------------------------------------------------
alter table public.health_logs add column if not exists photo_path text
  check (photo_path is null or char_length(photo_path) <= 300);

alter table public.health_logs add column if not exists source text not null default 'manual'
  check (char_length(source) between 1 and 40);

alter table public.health_logs drop constraint if exists health_logs_kind_check;
alter table public.health_logs add constraint health_logs_kind_check
  check (kind in ('sleep','water','workout','mood','energy','steps','weight','meal'));

-- Weight is stored in grams, which needs a higher limit than the 100000 set in 0001.
alter table public.health_logs drop constraint if exists health_logs_value_check;
alter table public.health_logs add constraint health_logs_value_check
  check (value is null or (value >= 0 and value <= 1000000));

-- Workouts and meals may have no number. Every other kind needs one.
alter table public.health_logs drop constraint if exists health_value_rule;
alter table public.health_logs add constraint health_value_rule
  check (kind in ('workout','meal') or value is not null);

alter table public.health_logs drop constraint if exists health_ranges;
alter table public.health_logs add constraint health_ranges check (
  (kind = 'steps' and value between 0 and 200000)
  or (kind = 'weight' and value between 1000 and 300000)
  or kind not in ('steps','weight')
);

-- Steps and weight are one value per day, like sleep, mood and energy.
drop index if exists public.health_logs_one_per_day;
create unique index health_logs_one_per_day on public.health_logs (user_id, log_date, kind)
  where kind in ('sleep','mood','energy','steps','weight') and deleted_at is null;

-- ---------------------------------------------------------------------------
-- 2. Medicines, the doses taken each day, and appointments
-- ---------------------------------------------------------------------------
create table if not exists public.health_medicines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  dose text not null default '' check (char_length(dose) <= 80),
  -- The times of day the medicine is due. Each time is one slot to tick off.
  times time[] not null default '{}' check (array_length(times, 1) is null or array_length(times, 1) <= 8),
  notes text not null default '' check (char_length(notes) <= 500),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists health_medicines_user_idx on public.health_medicines (user_id, archived);

create table if not exists public.health_dose_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  medicine_id uuid not null references public.health_medicines (id) on delete cascade,
  log_date date not null,
  slot time not null,
  taken boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (medicine_id, log_date, slot)
);
create index if not exists health_dose_logs_user_idx on public.health_dose_logs (user_id, log_date);

create table if not exists public.health_appointments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  -- Stored in UTC. The app shows it in Asia/Kolkata.
  starts_at timestamptz not null,
  place text not null default '' check (char_length(place) <= 200),
  notes text not null default '' check (char_length(notes) <= 1000),
  done boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists health_appointments_user_idx on public.health_appointments (user_id, starts_at);

-- ---------------------------------------------------------------------------
-- 3. Journal: one entry per day
-- ---------------------------------------------------------------------------
create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_date date not null,
  -- The prompt the entry answers. It is saved with the entry, so it never changes later.
  prompt text not null default '' check (char_length(prompt) <= 300),
  body text not null default '' check (char_length(body) <= 10000),
  gratitude text[] not null default '{}'
    check (array_length(gratitude, 1) is null or array_length(gratitude, 1) <= 3),
  photo_paths text[] not null default '{}'
    check (array_length(photo_paths, 1) is null or array_length(photo_paths, 1) <= 4),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint journal_gratitude_size check (char_length(array_to_string(gratitude, ' ')) <= 600),
  unique (user_id, entry_date)
);

-- ---------------------------------------------------------------------------
-- 4. Learning: books, courses, skills. Notes belong to one item.
-- ---------------------------------------------------------------------------
create table if not exists public.learning_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  kind text not null default 'book' check (kind in ('book','course','skill','other')),
  provider text not null default '' check (char_length(provider) <= 120),
  status text not null default 'planned' check (status in ('planned','in_progress','done')),
  -- Progress in the unit the user picks. The total is optional: a skill may not have one.
  progress_current integer not null default 0 check (progress_current >= 0 and progress_current <= 1000000),
  progress_total integer check (progress_total is null or progress_total between 1 and 1000000),
  unit text not null default 'pages' check (char_length(unit) <= 20),
  target_date date,
  started_on date,
  finished_on date,
  archived boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint learning_progress_fits check (progress_total is null or progress_current <= progress_total)
);
create index if not exists learning_items_user_idx on public.learning_items (user_id, status);

create table if not exists public.learning_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.learning_items (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists learning_notes_user_item_idx on public.learning_notes (user_id, item_id);

-- ---------------------------------------------------------------------------
-- 5. People: birthdays, catch-ups and gift ideas
-- ---------------------------------------------------------------------------
create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  relationship text not null default '' check (char_length(relationship) <= 60),
  birth_month smallint check (birth_month is null or birth_month between 1 and 12),
  birth_day smallint check (birth_day is null or birth_day between 1 and 31),
  birth_year smallint check (birth_year is null or birth_year between 1900 and 2100),
  -- How often the user wants to be in touch. Null means no catch-up reminder.
  catch_up_days integer check (catch_up_days is null or catch_up_days between 1 and 365),
  last_contact_on date,
  gift_ideas text[] not null default '{}'
    check (array_length(gift_ideas, 1) is null or array_length(gift_ideas, 1) <= 30),
  notes text not null default '' check (char_length(notes) <= 2000),
  archived boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint people_birthday_complete check ((birth_month is null) = (birth_day is null))
);
create index if not exists people_user_idx on public.people (user_id, archived);

-- ---------------------------------------------------------------------------
-- 6. Home: renewals, warranties, chores and travel plans. Shopping items and documents are separate.
-- ---------------------------------------------------------------------------
create table if not exists public.home_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('renewal','warranty','chore','travel')),
  title text not null check (char_length(title) between 1 and 160),
  notes text not null default '' check (char_length(notes) <= 2000),
  -- Renewal or warranty end, chore due date, or travel start.
  item_date date,
  -- Travel end.
  end_date date,
  -- Chores: how many days after they were last done they are due again.
  repeat_every_days integer check (repeat_every_days is null or repeat_every_days between 1 and 366),
  last_done_on date,
  -- Renewals and travel plans: done means renewed or finished.
  done boolean not null default false,
  archived boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint home_dates_order check (end_date is null or item_date is null or end_date >= item_date)
);
create index if not exists home_items_user_kind_idx on public.home_items (user_id, kind, item_date);

create table if not exists public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  list_name text not null default 'Groceries' check (char_length(list_name) between 1 and 60),
  name text not null check (char_length(name) between 1 and 160),
  quantity text not null default '' check (char_length(quantity) <= 40),
  done boolean not null default false,
  sort_order integer not null default 0 check (sort_order >= 0),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shopping_items_user_idx on public.shopping_items (user_id, list_name, sort_order);

-- Documents: details always, and the file itself when one is uploaded (private bucket "documents").
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  category text not null default 'other' check (category in ('identity','insurance','property','vehicle','finance','other')),
  expires_on date,
  notes text not null default '' check (char_length(notes) <= 2000),
  file_path text check (file_path is null or char_length(file_path) <= 300),
  file_name text not null default '' check (char_length(file_name) <= 200),
  file_type text not null default '' check (char_length(file_type) <= 100),
  file_size integer check (file_size is null or file_size >= 0),
  home_item_id uuid references public.home_items (id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists documents_user_idx on public.documents (user_id, category);

-- ---------------------------------------------------------------------------
-- 7. Owner checks. A row may only point at rows that belong to the same user.
-- ---------------------------------------------------------------------------
create or replace function public.check_phase5_owner()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_table_name = 'learning_notes' then
    if (tg_op = 'INSERT' or new.item_id is distinct from old.item_id) and not exists (
      select 1 from public.learning_items i where i.id = new.item_id and i.user_id = new.user_id
    ) then
      raise exception 'learning item does not belong to this user';
    end if;
  elsif tg_table_name = 'health_dose_logs' then
    if (tg_op = 'INSERT' or new.medicine_id is distinct from old.medicine_id) and not exists (
      select 1 from public.health_medicines m where m.id = new.medicine_id and m.user_id = new.user_id
    ) then
      raise exception 'medicine does not belong to this user';
    end if;
  elsif tg_table_name = 'documents' then
    if new.home_item_id is not null and (tg_op = 'INSERT' or new.home_item_id is distinct from old.home_item_id) and not exists (
      select 1 from public.home_items h where h.id = new.home_item_id and h.user_id = new.user_id
    ) then
      raise exception 'home item does not belong to this user';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists learning_notes_check_owner on public.learning_notes;
create trigger learning_notes_check_owner before insert or update of item_id on public.learning_notes
  for each row execute function public.check_phase5_owner();
drop trigger if exists health_dose_logs_check_owner on public.health_dose_logs;
create trigger health_dose_logs_check_owner before insert or update of medicine_id on public.health_dose_logs
  for each row execute function public.check_phase5_owner();
drop trigger if exists documents_check_owner on public.documents;
create trigger documents_check_owner before insert or update of home_item_id on public.documents
  for each row execute function public.check_phase5_owner();

-- ---------------------------------------------------------------------------
-- 8. updated_at triggers for the new tables
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['health_medicines','health_dose_logs','health_appointments','journal_entries','learning_items','learning_notes','people','home_items','shopping_items','documents']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Row Level Security: each user sees and changes only their own rows
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['health_medicines','health_dose_logs','health_appointments','journal_entries','learning_items','learning_notes','people','home_items','shopping_items','documents']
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
revoke all on public.health_medicines, public.health_dose_logs, public.health_appointments, public.journal_entries,
  public.learning_items, public.learning_notes, public.people, public.home_items, public.shopping_items, public.documents from anon;

-- Table access. This project does not grant it automatically, so it is granted here.
grant select, insert, update, delete on public.health_medicines, public.health_dose_logs, public.health_appointments,
  public.journal_entries, public.learning_items, public.learning_notes, public.people, public.home_items,
  public.shopping_items, public.documents to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;

-- ---------------------------------------------------------------------------
-- 10. Private buckets for journal photos, meal photos and documents.
-- Each user can reach only the files in their own folder, named by their user id.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('journal-photos', 'journal-photos', false, 5242880, array['image/jpeg','image/png','image/webp']),
  ('health-photos', 'health-photos', false, 5242880, array['image/jpeg','image/png','image/webp']),
  ('documents', 'documents', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

do $$
declare
  b text;
  prefix text;
begin
  foreach b in array array['journal-photos','health-photos','documents']
  loop
    prefix := replace(b, '-', '_');
    execute format('drop policy if exists %I on storage.objects', prefix || '_owner_select');
    execute format('drop policy if exists %I on storage.objects', prefix || '_owner_insert');
    execute format('drop policy if exists %I on storage.objects', prefix || '_owner_update');
    execute format('drop policy if exists %I on storage.objects', prefix || '_owner_delete');
    execute format('create policy %I on storage.objects for select to authenticated using (bucket_id = %L and (storage.foldername(name))[1] = (select auth.uid())::text)', prefix || '_owner_select', b);
    execute format('create policy %I on storage.objects for insert to authenticated with check (bucket_id = %L and (storage.foldername(name))[1] = (select auth.uid())::text)', prefix || '_owner_insert', b);
    execute format('create policy %I on storage.objects for update to authenticated using (bucket_id = %L and (storage.foldername(name))[1] = (select auth.uid())::text) with check (bucket_id = %L and (storage.foldername(name))[1] = (select auth.uid())::text)', prefix || '_owner_update', b, b);
    execute format('create policy %I on storage.objects for delete to authenticated using (bucket_id = %L and (storage.foldername(name))[1] = (select auth.uid())::text)', prefix || '_owner_delete', b);
  end loop;
end;
$$;
