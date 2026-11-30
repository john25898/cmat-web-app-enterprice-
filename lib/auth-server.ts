/**
 * Server-only credential verification.
 *
 * Two sources of truth, in priority order:
 *
 *   1. `CHAK_DATA_DIR/credentials.json` — passwords changed from the app (see
 *      `lib/credential-store.ts`).
 *   2. `data/users.json` — the committed bcrypt baseline, bundled at build time.
 *
 * Checking the override first is what makes a changed password survive a
 * deploy, while the committed file stays a safe fallback: if the override file
 * is lost or damaged, everyone reverts to their original password instead of
 * being locked out.
 *
 * `data/users.json` is imported exclusively from this module, which is guarded
 * by `server-only` so that a client component can never accidentally pull the
 * account store (and its hashes) into a browser bundle.
 */

import "server-only";

import bcrypt from "bcryptjs";

import usersData from "@/data/users.json";
import type { AuthUser, UserRole } from "./auth";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  readPasswordOverride,
  writePasswordOverride,
} from "./credential-store";
import { describeStore } from "./server-store";

interface StoredUser {
  email: string;
  passwordHash: string;
  role: string;
  name: string;
  facility?: string;
  county?: string;
  jobTitle?: string;
  phone?: string;
  idNumber?: string;
}

const USERS = usersData as unknown as Record<string, StoredUser>;

/** bcrypt cost for a new password. Matches the committed hashes. */
const HASH_ROUNDS = 10;

function keyFor(email: string): string {
  return email.trim().toLowerCase();
}

function toAuthUser(user: StoredUser): AuthUser {
  return {
    email: user.email,
    name: user.name,
    role: user.role as UserRole,
    facility: user.facility ?? "",
    county: user.county ?? "",
    jobTitle: user.jobTitle ?? "",
    phone: user.phone ?? "",
    idNumber: user.idNumber,
  };
}

/**
 * The hash that currently applies to an account: the override when the password
 * has been changed, otherwise the committed baseline. Null for unknown accounts.
 */
export async function currentPasswordHash(
  email: string,
): Promise<string | null> {
  if (typeof email !== "string") return null;
  const key = keyFor(email);
  if (!key) return null;

  const account = USERS[key];
  if (!account) return null;

  const override = await readPasswordOverride(key);
  return override?.passwordHash ?? account.passwordHash ?? null;
}

/** Compares a password against a hash, treating a malformed hash as a miss. */
function matches(password: string, hash: string): boolean {
  try {
    return bcrypt.compareSync(password, hash);
  } catch {
    return false;
  }
}

/**
 * Validates an email + password pair.
 * Returns the authenticated user (never including the hash) or null.
 */
export async function verifyCredentials(
  email: string,
  password: string,
): Promise<AuthUser | null> {
  if (typeof email !== "string" || typeof password !== "string") return null;

  const key = keyFor(email);
  if (!key || !password) return null;

  const user = USERS[key];
  if (!user) return null;

  const hash = await currentPasswordHash(key);
  if (!hash) return null;
  if (!matches(password, hash)) return null;

  return toAuthUser(user);
}

/** Looks up a user record by email without a password check (server-side only). */
export function findUserByEmail(email: string): AuthUser | null {
  if (typeof email !== "string") return null;
  const user = USERS[keyFor(email)];
  return user ? toAuthUser(user) : null;
}

/** Total number of accounts. */
export const ACCOUNT_COUNT = Object.keys(USERS).length;

// ─── Changing a password ────────────────────────────────────────────────────

export type ChangePasswordFailure = {
  ok: false;
  /** HTTP status the route should return. */
  status: number;
  /** Form field the message belongs to, when there is one. */
  field?: "currentPassword" | "newPassword";
  error: string;
};

export type ChangePasswordSuccess = {
  ok: true;
  /** True when the new password is stored and survives a redeploy. */
  persisted: boolean;
};

export type ChangePasswordResult = ChangePasswordSuccess | ChangePasswordFailure;

function fail(
  error: string,
  status = 400,
  field?: "currentPassword" | "newPassword",
): ChangePasswordFailure {
  return { ok: false, status, error, field };
}

/**
 * Replace an account's password.
 *
 * The current password is required even though the caller already holds a valid
 * session: a borrowed, unlocked browser must not be enough to take the account
 * over. The new hash is written to the override file, so it applies immediately
 * and outlives the next deploy.
 */
export async function changePassword(
  email: string,
  currentPassword: unknown,
  newPassword: unknown,
): Promise<ChangePasswordResult> {
  if (typeof email !== "string" || !keyFor(email)) {
    return fail("Your session is not valid. Sign in again.", 401);
  }
  if (typeof currentPassword !== "string" || currentPassword.length === 0) {
    return fail("Enter your current password.", 400, "currentPassword");
  }
  if (typeof newPassword !== "string" || newPassword.length === 0) {
    return fail("Enter a new password.", 400, "newPassword");
  }

  const key = keyFor(email);
  const account = USERS[key];
  if (!account) {
    return fail("This account no longer exists. Contact Program HR.", 404);
  }

  const hash = await currentPasswordHash(key);
  if (!hash || !matches(currentPassword, hash)) {
    return fail("Your current password is incorrect.", 401, "currentPassword");
  }

  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return fail(
      `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
      400,
      "newPassword",
    );
  }
  if (newPassword.length > MAX_PASSWORD_LENGTH) {
    return fail(
      `Use at most ${MAX_PASSWORD_LENGTH} characters.`,
      400,
      "newPassword",
    );
  }
  if (newPassword === currentPassword) {
    return fail(
      "Your new password must be different from the current one.",
      400,
      "newPassword",
    );
  }

  let newHash: string;
  try {
    newHash = bcrypt.hashSync(newPassword, HASH_ROUNDS);
  } catch {
    return fail("Could not secure the new password. Try again.", 500);
  }

  try {
    await writePasswordOverride(key, newHash);
  } catch (error) {
    console.error("[auth] could not persist the new password:", error);
    return fail(
      "Your password could not be saved on the server. Nothing was changed — try again, or contact Program HR.",
      500,
    );
  }

  // Read it back, so a permissions or disk problem is reported now rather than
  // at the user's next login attempt.
  const readBack = await currentPasswordHash(key);
  if (!readBack || !matches(newPassword, readBack)) {
    return fail(
      "The new password did not survive a read-back check. Nothing was changed — try again, or contact Program HR.",
      500,
    );
  }

  console.log(`[auth] password changed for ${key}`);
  // On a host with an ephemeral filesystem the new hash lives only until the
  // next restart, so say so instead of implying it is safe forever.
  return { ok: true, persisted: describeStore().mode === "durable" };
}
