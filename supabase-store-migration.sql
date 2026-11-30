-- Durable record storage for the CHAK timesheet app.
--
-- Run this once in the Supabase SQL editor of the project referenced by
-- SUPABASE_URL. lib/server-store.ts talks to these tables over the REST API:
--
--   SELECT  <table>?select=id,data&order=id.asc
--   UPSERT  <table>  with  Prefer: resolution=merge-duplicates
--
-- Each record is stored whole in the `data` jsonb column, so the application
-- shape can evolve without a migration. `id` is the application's own record
-- id (a uuid, or a composite key like "<month>-<staff-email>").
--
-- Rows are read and written server-side with the anon or service-role key, so
-- RLS is left disabled here. If you enable RLS, use the service-role key in
-- SUPABASE_SERVICE_ROLE_KEY instead, or add policies that allow the API role.

create table if not exists public.timesheets (
  id   text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.leave_requests (
  id   text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.employees (
  id   text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);

-- HR change requests additionally need a type and the id of the record they
-- refer to; the store fills both from the record body on every write.
create table if not exists public.hr_employee_changes (
  id          text primary key,
  change_type text not null,
  ref_id      text not null,
  data        jsonb not null,
  created_at  timestamptz not null default now()
);

create index if not exists timesheets_data_idx on public.timesheets using gin (data);
create index if not exists leave_requests_data_idx on public.leave_requests using gin (data);
create index if not exists employees_data_idx on public.employees using gin (data);
create index if not exists hr_employee_changes_data_idx on public.hr_employee_changes using gin (data);
