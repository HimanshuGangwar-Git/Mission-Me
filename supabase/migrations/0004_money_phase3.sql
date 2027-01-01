-- Mission Me, migration 4: the complete Money module (Phase 3).
-- Adds accounts, transfers, budgets, bills/EMIs/subscriptions, savings goals, lent and borrowed money,
-- investments, receipt photos (a private Storage bucket) and bank CSV import.
-- Nothing is removed. Existing money entries keep working, and their account stays empty until you choose one.
-- Run after 0001, 0002 and 0003.
-- Safe to run again: each step checks whether it is already in place.

-- ---------------------------------------------------------------------------
-- Accounts: cash, bank, credit card and wallet. Name and last 4 digits only.
-- Accounts are archived, never deleted, so balances and history stay correct.
-- ---------------------------------------------------------------------------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null check (kind in ('cash','bank','credit_card','wallet')),
  last4 text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  -- Negative for a credit card that is already owed money.
  opening_balance_paise bigint not null default 0 check (opening_balance_paise between -100000000000 and 100000000000),
  archived boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists accounts_user_idx on public.accounts (user_id, archived);

-- ---------------------------------------------------------------------------
-- Savings goals and investments are "pots". Money moves in and out of them with transfers.
-- ---------------------------------------------------------------------------
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  target_paise bigint not null check (target_paise > 0),
  target_date date,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The current value is typed in by hand. Money put in is recorded as a transfer to the investment.
create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('fixed_deposit','mutual_fund','stocks','ppf','gold','other')),
  current_value_paise bigint not null check (current_value_paise >= 0),
  value_date date not null,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Bills, EMIs and subscriptions. A payment is an expense linked to the bill.
-- ---------------------------------------------------------------------------
create table if not exists public.obligations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('bill','emi','subscription')),
  amount_paise bigint not null check (amount_paise > 0),
  frequency text not null default 'monthly' check (frequency in ('monthly','quarterly','yearly')),
  due_day smallint not null check (due_day between 1 and 31),
  -- First day of the first month this bill is due.
  start_month date not null,
  -- How many payments in total (for an EMI). Null means no end.
  installments integer check (installments is null or installments between 1 and 600),
  category text not null default 'Bills' check (char_length(category) between 1 and 40),
  note text not null default '' check (char_length(note) <= 300),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists obligations_user_idx on public.obligations (user_id, archived);

-- ---------------------------------------------------------------------------
-- Bank CSV imports. One row per file imported to one account.
-- ---------------------------------------------------------------------------
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid references public.accounts (id) on delete set null,
  file_name text not null default '' check (char_length(file_name) <= 120),
  row_count integer not null default 0 check (row_count >= 0),
  imported_count integer not null default 0 check (imported_count >= 0),
  skipped_count integer not null default 0 check (skipped_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Money entries: link to an account, a bill, a receipt photo and an import.
-- A fingerprint identifies an imported row, so the same row can never be imported twice.
-- ---------------------------------------------------------------------------
alter table public.money_entries
  add column if not exists account_id uuid references public.accounts (id) on delete set null,
  add column if not exists obligation_id uuid references public.obligations (id) on delete set null,
  add column if not exists receipt_path text check (receipt_path is null or char_length(receipt_path) <= 300),
  add column if not exists import_batch_id uuid references public.import_batches (id) on delete set null,
  add column if not exists import_fingerprint text check (import_fingerprint is null or char_length(import_fingerprint) <= 64);

-- These two rules are dropped and added again, so that a second run does not fail on them.
alter table public.money_entries drop constraint if exists money_obligation_is_expense;
alter table public.money_entries add constraint money_obligation_is_expense check (obligation_id is null or kind = 'expense');
alter table public.money_entries drop constraint if exists money_import_unique;
alter table public.money_entries add constraint money_import_unique unique (user_id, import_fingerprint);
create index if not exists money_entries_user_account_idx on public.money_entries (user_id, account_id);
create index if not exists money_entries_user_obligation_idx on public.money_entries (user_id, obligation_id);

-- ---------------------------------------------------------------------------
-- Transfers between accounts, savings goals and investments. They are never income or expense.
-- ---------------------------------------------------------------------------
create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  from_kind text not null check (from_kind in ('account','goal','investment')),
  from_id uuid not null,
  to_kind text not null check (to_kind in ('account','goal','investment')),
  to_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  transfer_date date not null,
  note text not null default '' check (char_length(note) <= 300),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transfers_not_same check (not (from_kind = to_kind and from_id = to_id))
);
create index if not exists transfers_user_date_idx on public.transfers (user_id, transfer_date);

-- ---------------------------------------------------------------------------
-- Monthly budget for one category. One budget per category.
-- ---------------------------------------------------------------------------
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (char_length(category) between 1 and 40),
  amount_paise bigint not null check (amount_paise > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, category)
);

-- ---------------------------------------------------------------------------
-- Money lent to someone, or borrowed from someone. The cash moves through an account.
-- ---------------------------------------------------------------------------
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  direction text not null check (direction in ('lent','borrowed')),
  person text not null check (char_length(person) between 1 and 80),
  principal_paise bigint not null check (principal_paise > 0),
  start_date date not null,
  account_id uuid not null references public.accounts (id) on delete restrict,
  note text not null default '' check (char_length(note) <= 300),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.loan_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete restrict,
  amount_paise bigint not null check (amount_paise > 0),
  payment_date date not null,
  note text not null default '' check (char_length(note) <= 300),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists loan_payments_loan_idx on public.loan_payments (loan_id);

-- ---------------------------------------------------------------------------
-- Owner checks. A row may only point at rows that belong to the same user.
-- ---------------------------------------------------------------------------
create or replace function public.pot_exists(p_user uuid, p_kind text, p_id uuid)
returns boolean
language plpgsql
stable
set search_path = public
as $$
begin
  if p_kind = 'account' then
    return exists (select 1 from public.accounts a where a.id = p_id and a.user_id = p_user);
  elsif p_kind = 'goal' then
    return exists (select 1 from public.savings_goals g where g.id = p_id and g.user_id = p_user);
  elsif p_kind = 'investment' then
    return exists (select 1 from public.investments i where i.id = p_id and i.user_id = p_user);
  end if;
  return false;
end;
$$;

create or replace function public.check_transfer_pots()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.pot_exists(new.user_id, new.from_kind, new.from_id) then
    raise exception 'source does not belong to this user';
  end if;
  if not public.pot_exists(new.user_id, new.to_kind, new.to_id) then
    raise exception 'destination does not belong to this user';
  end if;
  return new;
end;
$$;

create or replace function public.check_money_owner()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_table_name = 'money_entries' then
    if new.account_id is not null and not exists (
      select 1 from public.accounts a where a.id = new.account_id and a.user_id = new.user_id
    ) then
      raise exception 'account does not belong to this user';
    end if;
    if new.obligation_id is not null and not exists (
      select 1 from public.obligations o where o.id = new.obligation_id and o.user_id = new.user_id
    ) then
      raise exception 'bill does not belong to this user';
    end if;
  elsif tg_table_name = 'loans' then
    if not exists (select 1 from public.accounts a where a.id = new.account_id and a.user_id = new.user_id) then
      raise exception 'account does not belong to this user';
    end if;
  elsif tg_table_name = 'loan_payments' then
    if not exists (select 1 from public.accounts a where a.id = new.account_id and a.user_id = new.user_id) then
      raise exception 'account does not belong to this user';
    end if;
    if not exists (select 1 from public.loans l where l.id = new.loan_id and l.user_id = new.user_id) then
      raise exception 'loan does not belong to this user';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfers_check_pots on public.transfers;
create trigger transfers_check_pots before insert or update of from_kind, from_id, to_kind, to_id on public.transfers
  for each row execute function public.check_transfer_pots();
drop trigger if exists money_entries_check_owner on public.money_entries;
create trigger money_entries_check_owner before insert or update of account_id, obligation_id on public.money_entries
  for each row execute function public.check_money_owner();
drop trigger if exists loans_check_owner on public.loans;
create trigger loans_check_owner before insert or update of account_id on public.loans
  for each row execute function public.check_money_owner();
drop trigger if exists loan_payments_check_owner on public.loan_payments;
create trigger loan_payments_check_owner before insert or update of account_id, loan_id on public.loan_payments
  for each row execute function public.check_money_owner();

-- ---------------------------------------------------------------------------
-- updated_at triggers for the new tables
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['accounts','savings_goals','investments','obligations','import_batches','transfers','budgets','loans','loan_payments']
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
  foreach t in array array['accounts','savings_goals','investments','obligations','import_batches','transfers','budgets','loans','loan_payments']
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
revoke all on public.accounts, public.savings_goals, public.investments, public.obligations, public.import_batches,
  public.transfers, public.budgets, public.loans, public.loan_payments from anon;

-- Table access. This project does not grant it automatically, so it is granted here.
grant select, insert, update, delete on public.accounts, public.savings_goals, public.investments, public.obligations,
  public.import_batches, public.transfers, public.budgets, public.loans, public.loan_payments to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Receipt photos: a private bucket. Each user can reach only their own folder, named by their user id.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists receipts_owner_select on storage.objects;
drop policy if exists receipts_owner_insert on storage.objects;
drop policy if exists receipts_owner_update on storage.objects;
drop policy if exists receipts_owner_delete on storage.objects;
create policy receipts_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy receipts_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy receipts_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy receipts_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- Replace the single "fixed bills" total from Settings with one bill, so the number does not change
-- and nothing is counted twice. The total is set to zero afterwards. Split it up and archive it.
-- ---------------------------------------------------------------------------
insert into public.obligations (user_id, name, kind, amount_paise, frequency, due_day, start_month, category, note)
select p.user_id,
       'Fixed bills (from setup)',
       'bill',
       p.fixed_bills_paise,
       'monthly',
       1,
       date_trunc('month', p.created_at at time zone 'Asia/Kolkata')::date,
       'Bills',
       'Moved by migration 0004. Split it, then archive this one.'
from public.profiles p
where p.fixed_bills_paise > 0
  and not exists (
    select 1 from public.obligations o where o.user_id = p.user_id and o.name = 'Fixed bills (from setup)'
  );

update public.profiles set fixed_bills_paise = 0 where fixed_bills_paise > 0;
