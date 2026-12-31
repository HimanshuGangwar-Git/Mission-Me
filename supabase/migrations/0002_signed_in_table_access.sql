-- Mission Me, migration 2: let signed-in users use the Phase 1 tables.
-- This Supabase project does not give table access automatically, so signed-in users got
-- "permission denied" on every table. Row Level Security (migration 1) still limits each
-- signed-in user to rows they own, and anonymous visitors still get nothing.

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
