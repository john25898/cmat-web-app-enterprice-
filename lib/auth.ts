/**
 * CHAK Timesheet Portal — shared auth types.
 *
 * This module is safe to import from client components: it contains types and
 * constants only. Credential verification lives in `lib/auth-server.ts`, which
 * is server-only, and the account store (`data/users.json`) holds bcrypt hashes
 * that never reach the browser.
 *
 * The CMAT and Story roles that used to live here have been moved to their own
 * repository (github.com/john25898/CMAT). This app is now timesheets only.
 */

export type UserRole =
  | "staff"
  | "facility_incharge"
  | "county_rep"
  | "program_hr"
  | "finance";

/**
 * County Representatives are an OVERSIGHT role, not an approval step.
 *
 * Timesheets flow Staff → Facility In-Charge → Program HR → Finance. A county
 * rep can open any timesheet that has already been submitted by staff in their
 * own county, but they cannot approve, return, sign or forward anything. Nothing
 * is ever routed to them — they only watch.
 */
export const READ_ONLY_ROLES: UserRole[] = ["county_rep"];

export interface AuthUser {
  email: string;
  name: string;
  role: UserRole;
  facility: string;
  county: string;
  jobTitle: string;
  phone: string;
  idNumber?: string;
}

/** Roles that require real credentials from the employee roster. */
export const SECURED_ROLES: UserRole[] = [
  "staff",
  "facility_incharge",
  "county_rep",
  "program_hr",
  "finance",
];

export const ROLE_LABELS: Record<UserRole, string> = {
  staff: "Staff",
  facility_incharge: "Facility In-Charge",
  county_rep: "County Representative",
  program_hr: "Program HR",
  finance: "Finance",
};
