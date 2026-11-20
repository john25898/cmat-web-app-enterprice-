# CHAK Timesheet Portal

Staff timesheet capture, leave requests and multi-level approval workflow for CHAK.

> **Scope:** This application handles **timesheets only**.
> The CMAT workplan/report tool and the CHAK Story Capture tool have been moved to a
> separate repository: **[john25898/CMAT](https://github.com/john25898/CMAT)**.

---

## Roles

There are five roles. The role is selected on the login screen before signing in.

| Role | Purpose |
|------|---------|
| **Staff** | Fill in and submit daily/monthly timesheets, request leave |
| **Facility In-Charge** | Review and first-level approve timesheets for their facility |
| **County Rep** | County-level review and approval |
| **Program HR** | Final approval, employee master data and HR change requests |
| **Finance** | Payroll-facing view of approved timesheets |

Role definitions live in `lib/auth.ts` (`UserRole`, `SECURED_ROLES`). The account list
(264 accounts) lives in `data/users.json`.

---

## Tech stack

- **Next.js 16.2.6** (App Router, Turbopack)
- **React 19** / **TypeScript 5.7**
- **Tailwind CSS 4**
- **Supabase** (optional persistence for timesheets, leave and HR changes)
- **jsPDF / jsPDF-AutoTable** for PDF exports

---

## Getting started

```bash
pnpm install
pnpm dev
```

Then open <http://localhost:3000>.

Other scripts:

```bash
pnpm build     # production build
pnpm start     # serve the production build
pnpm lint      # eslint
```

### Environment variables

Create `.env.local` in the project root:

```
NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
```

If these are not set, the app still runs — Supabase-backed sync is simply unavailable
and data stays in browser storage.

---

## Database setup

Run `supabase-migration.sql` in the Supabase SQL editor. It creates:

1. `leave_requests`
2. `employees` (mirror of the HR master list)
3. `timesheets`
4. `hr_employee_changes`

All tables are protected with RLS policies. If you also use the CMAT app, run that
repository's own migration file against the same project (or a separate one).

Optional: `supabase-timesheets-migration.sql` contains the timesheet-specific additions.

---

## Project structure

```
app/
  page.tsx                      login gate + role router
  layout.tsx                    root layout and metadata
  globals.css                   Tailwind theme
  api/seed-timesheet/route.ts   dev helper to seed a timesheet
components/
  LoginPage.tsx                 role picker + credentials form
  StaffTimesheetDashboard.tsx   staff entry, submit, leave requests
  FacilityInchargeDashboard.tsx facility-level review and approval
  CountyRepDashboard.tsx        county-level review and approval
  ProgramHRDashboard.tsx        final approval, employee master data
  FinanceDashboard.tsx          approved-timesheet / payroll view
  TimesheetReadOnlyView.tsx     shared read-only timesheet renderer
  ui/button.tsx
lib/
  auth.ts                       roles, accounts, authenticate()
  timesheetBackend.ts           timesheet persistence
  staffBackend.ts               employee/staff master data
  leaveBackend.ts               leave request persistence
  timesheetDownload.ts          CSV/PDF export helpers
  utils.ts                      cn() and misc helpers
data/users.json                 264 accounts
scripts/                        credential / docs generators (Python)
```

---

## Notes

- Authentication is **client-side**, reading `data/users.json`. It is intended for
  internal, trusted-network use — not a hardened public auth system.
- `next.config.mjs` sets `typescript.ignoreBuildErrors: true`, so a build will succeed
  even with outstanding type errors. Fix them before relying on type safety.
- Session is persisted in `localStorage` under the key `chak-session`.

## Related

- **CMAT workplans, field reports & CHAK story capture** → <https://github.com/john25898/CMAT>
