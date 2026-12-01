# CHAK Timesheet Portal

Staff timesheet capture, leave requests and multi-level approval workflow for CHAK.

> **Scope:** This application handles **timesheets only**.
> The CMAT workplan/report tool and the CHAK Story Capture tool have been moved to a
> separate repository: **[john25898/CMAT](https://github.com/john25898/CMAT)**.

---

## Roles

There are five roles. Users sign in with **only their email and password** — there is no
role picker. The server looks up the account and derives the role, facility and county
from it, so a person cannot claim a role they do not hold.

| Role                      | Purpose                                                             |
| ------------------------- | ------------------------------------------------------------------- |
| **Staff**                 | Fill in and submit daily/monthly timesheets, request leave          |
| **Facility In-Charge**    | Review and first-level approve timesheets for their facility        |
| **Program HR**            | Final approval, employee master data and HR change requests         |
| **Finance**               | Payroll-facing view of approved timesheets                          |
| **County Representative** | Oversight only — reads timesheets already submitted in their county |

Role definitions live in `lib/auth.ts` (`UserRole`, `SECURED_ROLES`, `ROLE_LABELS`).
The 264 credentials live in `data/users.json`; `data/roster.json` is a client-safe
mirror of the same people **without** any password material.

### The County Representative is not an approval step

The approval chain is **Staff → Facility In-Charge → Program HR → Finance**. A County
Representative sits outside that chain entirely:

- Nothing is ever routed, emailed or forwarded to them.
- They see **only timesheets that staff have already submitted** (drafts are invisible)
  **in their own county**, and they can open and download those records.
- They cannot approve, return, sign, edit or forward anything — there are no such
  controls on their screens and no write path in `components/CountyRepDashboard.tsx`.

County reps are created one per county with staff in the roster, at
`countyrep.<county>@chak.org` (see `scripts/add-county-reps.mjs`).

---

## Authentication

Passwords are verified on the server and the session is a signed cookie, so no
credential is ever sent to the browser.

- `data/users.json` stores a **bcrypt hash** per account (cost 10, unique salt). There
  are no plaintext passwords in the repository.
- `lib/auth-server.ts` is the only module that imports `data/users.json`. It is marked
  `server-only`, so an accidental client import fails the build.
- `POST /api/auth/login` checks the password with `bcryptjs` and, on success, sets an
  `HttpOnly`, `SameSite=Lax`, 7-day cookie named `chak_session`.
- `POST /api/auth/logout` clears the cookie. `GET /api/auth/me` restores the session on
  page load.
- The cookie holds a stateless HS256 JWT signed with `AUTH_SECRET` (see `lib/session.ts`).
  Because it is `HttpOnly`, JavaScript cannot read or modify it.
- `proxy.ts` rejects unauthenticated requests to every `/api/*` route except the three
  auth endpoints above.

### Rotating or adding passwords

A plaintext list is only needed for the one-off migration and for producing the printed
credentials document. To rotate:

```bash
node scripts/hash-passwords.mjs   # backfills passwordHash for records that still have a
                                  # plaintext password, then re-emits data/roster.json
node scripts/verify-hashes.mjs    # round-trips every hash and rejects wrong passwords
node scripts/check-lockfile.mjs   # confirms pnpm-lock.yaml matches package.json
node scripts/test-auth.mjs http://localhost:3000   # 26 end-to-end auth checks
node scripts/scan-bundle.mjs      # fails if any secret reaches the client bundle
```

`scripts/hash-passwords.mjs` copies the original plaintext file to
`.git/users.plaintext.backup.json` (inside `.git/`, so it is never committed) before
rewriting `data/users.json`. Delete that backup once you are satisfied, and treat the
generated credentials `.docx`/`.xlsx` as confidential — both are gitignored.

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

Create `.env.local` in the project root (or copy `.env.example`):

```
# Required in production. Signs the session cookie.
AUTH_SECRET=<long-random-string>

# Durable record storage (recommended). Set both to keep records in Supabase.
SUPABASE_URL=<project-url>
SUPABASE_ANON_KEY=<anon-key>

# Only used when Supabase is not configured. Defaults to <project>/.data,
# and in production would have to be a persistent disk.
CHAK_DATA_DIR=
```

Generate a secret with:

```bash
node scripts/ensure-auth-secret.mjs
```

**`AUTH_SECRET` must be set on the deployed instance.** Without it the app falls back to
a built-in development secret and logs a warning; because that fallback value is in the
source, anyone could then forge a valid session cookie.

> **Supabase is used for record storage now, but not for auth.** Sign-in is handled by
> `/api/auth/*` and `data/users.json`; Supabase is only the durable database behind
> `/api/store`. See [Data storage and durability](#data-storage-and-durability).

---

## Data storage and durability

All timesheets, leave requests, the staff mirror and HR change requests live in a
single store served by `/api/store/:collection` (`lib/server-store.ts`). Writes are
union-merged by `id`, so nothing is ever deleted and a stale client cannot clobber
another user's submission.

The store picks a backend automatically:

| Condition                                           | Backend                                          | Survives redeploys? |
| --------------------------------------------------- | ------------------------------------------------ | ------------------- |
| `SUPABASE_URL` + `SUPABASE_ANON_KEY` set            | Supabase Postgres (`{ id, data jsonb }` per row) | **yes**             |
| otherwise, `CHAK_DATA_DIR` points at a mounted disk | local JSON files                                 | yes                 |
| otherwise                                           | local JSON files in `<project>/.data`            | **no**              |

Render (and Heroku, Cloud Run, Vercel) wipe their default filesystem on every deploy
and restart, which would silently delete every submitted timesheet. Render's **free
plan cannot attach a persistent disk**, so Supabase is the intended backend there.

```bash
# Is the current setup safe?
node scripts/verify-store.mjs --verbose
```

The app also reports this itself:

- On startup it prints a loud `EPHEMERAL STORAGE` warning if the store is unsafe.
- `GET /api/health` returns `durable: false` and `503` when the store is unusable, so a
  platform health check fails the deploy instead of coming up healthy and losing data.
- `GET /api/health?detail=1` (supervisor role) returns the backend, directory, mount,
  writability and per-collection counts.

### Deploying to Render

`render.yaml` in the repo root targets the free plan and relies on Supabase, since
**disks are not available on free compute plans**:

```yaml
plan: free
envVars:
  - key: AUTH_SECRET
    generateValue: true
  - key: SUPABASE_URL
    sync: false # set in the dashboard
  - key: SUPABASE_ANON_KEY
    sync: false # set in the dashboard
healthCheckPath: /api/health
```

For an existing service that was not created from the blueprint, set the same three
variables under **Environment** and add a health check path of `/api/health` under
**Settings**. No disk is needed.

If you upgrade to a paid instance type and prefer files over Supabase, add a disk
(mount path `/var/data`), set `CHAK_DATA_DIR=/var/data`, and leave the Supabase
variables unset.

As a last resort, `CHAK_ALLOW_EPHEMERAL_STORE=1` silences the warning and export data
regularly with `GET /api/store/backup` (supervisor role), which downloads the entire
store as one JSON file.

---

## Database setup

Run the SQL in `supabase-store-migration.sql` once against a new Supabase project.
It creates the four tables the store uses (`timesheets`, `leave_requests`, `employees`,
`hr_employee_changes`), each with an `id` primary key and a `data jsonb` column, plus
the two extra non-null columns `hr_employee_changes` needs (`change_type`, `ref_id`).

No migration is needed for shape changes — a record is stored whole in `data`, so
adding fields to a timesheet never requires a schema update.

---

## Project structure

```
app/
  page.tsx                      session restore + role router
  layout.tsx                    root layout and metadata
  globals.css                   Tailwind theme
  api/auth/login/route.ts       verify password, set session cookie
  api/auth/logout/route.ts      clear session cookie
  api/auth/me/route.ts          restore session from cookie
  api/seed-timesheet/route.ts   dev helper to seed a timesheet
components/
  LoginPage.tsx                 email + password sign-in form
  StaffTimesheetDashboard.tsx   staff entry, submit, leave requests
  FacilityInchargeDashboard.tsx facility-level review and approval
  ProgramHRDashboard.tsx        final approval, employee master data
  FinanceDashboard.tsx          approved-timesheet / payroll view
  TimesheetReadOnlyView.tsx     shared read-only timesheet renderer
  ui/button.tsx
lib/
  auth.ts                       roles and labels (client-safe, no data)
  auth-server.ts                bcrypt verification — imports users.json
  session.ts                    sign / verify the session JWT
  timesheetBackend.ts           timesheet persistence
  staffBackend.ts               employee/staff master data (reads roster.json)
  leaveBackend.ts               leave request persistence
  timesheetDownload.ts          CSV/PDF export helpers
  utils.ts                      cn() and misc helpers
data/users.json                 264 accounts with bcrypt passwordHash
data/roster.json                same people, identity fields only
proxy.ts                        requires a session for /api/* routes
scripts/                        migration, verification and doc generators
```

---

## Notes

- Authentication is verified **server-side** against bcrypt hashes and the session is an
  `HttpOnly` signed cookie. Nothing credential-related is sent to the browser — run
  `node scripts/scan-bundle.mjs` after a build to confirm.
- There is no user-management UI. Accounts are managed by editing the data files and
  re-running `scripts/hash-passwords.mjs`. To add a person, add an entry with a plaintext
  `password` and run the script; it will hash it and emit the roster row.
- `data/users.json` is committed with **bcrypt hashes**, not plaintext. This is acceptable
  (cost 10 with per-record salts) but treat the file as sensitive anyway.
- `next.config.mjs` sets `typescript.ignoreBuildErrors: true`, so a build will succeed
  even with outstanding type errors. Fix them before relying on type safety.
- The session lifetime is 7 days. Signing out clears the cookie; there is no server-side
  revocation list, so a stolen cookie stays valid until it expires. Changing `AUTH_SECRET`
  invalidates every session at once.
- `data/roster.json` ships to the browser, so it includes names, emails and phone numbers.
  Do not add salary or other confidential fields to it.

## Related

- **CMAT workplans, field reports & CHAK story capture** → <https://github.com/john25898/CMAT>
