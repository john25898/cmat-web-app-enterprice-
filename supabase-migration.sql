-- CHAK Timesheet Portal - Database Schema
-- Run this in your Supabase SQL Editor (https://supabase.com/dashboard/project/aarqmoujwdhpfdlylyzp/sql)
--
-- Scope: timesheets, leave requests, employee roster and HR employee changes.
-- The CMAT workplans/reports tables now live in the separate CMAT repository
-- (github.com/john25898/CMAT → supabase-migration.sql).

-- 1. Leave requests table (shared backend for leave sync with the HR dashboard)
--    The full request object is stored in `data` (JSONB) so the client keeps
--    its own shape without a schema change.
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id TEXT PRIMARY KEY,
  staff_email TEXT,
  staff_name TEXT,
  facility TEXT,
  leave_type TEXT,
  leave_days INT,
  start_date TEXT,
  reporting_date TEXT,
  status TEXT,
  data JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable all access for anon" ON public.leave_requests
  FOR ALL USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_leave_requests_status ON public.leave_requests(status);
CREATE INDEX IF NOT EXISTS idx_leave_requests_staff_email ON public.leave_requests(staff_email);

-- 2. Employees mirror table (staff roster sync for the HR dashboard)
--    The CMaT app mirrors its staff login roster here (fire-and-forget on
--    login, see lib/staffBackend.ts) so the HR dashboard can manage the same
--    181 employees. Auth/login itself is NOT affected — this is a read-only
--    mirror of name/role/facility/county.
CREATE TABLE IF NOT EXISTS public.employees (
  id TEXT PRIMARY KEY,          -- staff email (login id)
  email TEXT,
  name TEXT,
  role TEXT,
  facility TEXT,
  county TEXT,
  job_title TEXT,
  phone TEXT,
  id_number TEXT,
  data JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable all access for anon" ON public.employees
  FOR ALL USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_employees_role ON public.employees(role);
CREATE INDEX IF NOT EXISTS idx_employees_county ON public.employees(county);
CREATE INDEX IF NOT EXISTS idx_employees_facility ON public.employees(facility);

-- 3. Timesheets table (shared backend for timesheet sync with the HR dashboard)
--    Timesheets submitted in CMaT appear automatically in the HR dashboard
--    "Timesheets" page. The full submission object is stored in `data` (JSONB)
--    so both apps keep their own shape.
CREATE TABLE IF NOT EXISTS public.timesheets (
  id TEXT PRIMARY KEY,
  staff_email TEXT,
  staff_name TEXT,
  facility TEXT,
  year INT,
  month INT,
  status TEXT,
  data JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.timesheets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable all access for anon" ON public.timesheets
  FOR ALL USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_timesheets_status ON public.timesheets(status);
CREATE INDEX IF NOT EXISTS idx_timesheets_staff_email ON public.timesheets(staff_email);
CREATE INDEX IF NOT EXISTS idx_timesheets_month ON public.timesheets(year, month);

-- 4. HR employee changes table (HR dashboard modifications backend)
--    New workers added via "Add New Worker", contract extensions, employee
--    edits, departures, disabilities and transfers are stored here so they
--    survive reloads and are consistent across browsers/devices.
CREATE TABLE IF NOT EXISTS public.hr_employee_changes (
  id TEXT PRIMARY KEY,          -- `${change_type}:${ref_id}`
  change_type TEXT NOT NULL,    -- new_worker | employee_edit | disability | transfer
  ref_id TEXT,                  -- employee name or record id
  data JSONB,                   -- full record (both apps keep their own shape)
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.hr_employee_changes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable all access for anon" ON public.hr_employee_changes
  FOR ALL USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_hr_employee_changes_type ON public.hr_employee_changes(change_type);
CREATE INDEX IF NOT EXISTS idx_hr_employee_changes_ref ON public.hr_employee_changes(ref_id);
CREATE INDEX IF NOT EXISTS idx_hr_employee_changes_updated ON public.hr_employee_changes(updated_at);
