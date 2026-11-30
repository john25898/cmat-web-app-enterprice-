/**
 * Server-only credential verification.
 *
 * `data/users.json` holds bcrypt hashes. It is imported exclusively from this
 * module, which is guarded by `server-only` so that a client component can
 * never accidentally pull the account store into a browser bundle.
 */

import "server-only";

import bcrypt from "bcryptjs";

import usersData from "@/data/users.json";
import type { AuthUser, UserRole } from "./auth";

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
 * Validates an email + password pair against the bcrypt hashes.
 * Returns the authenticated user (never including the hash) or null.
 */
export function verifyCredentials(
  email: string,
  password: string,
): AuthUser | null {
  if (typeof email !== "string" || typeof password !== "string") return null;

  const key = email.trim().toLowerCase();
  if (!key || !password) return null;

  const user = USERS[key];
  if (!user || !user.passwordHash) return null;

  let matches = false;
  try {
    matches = bcrypt.compareSync(password, user.passwordHash);
  } catch {
    return null;
  }
  if (!matches) return null;

  return toAuthUser(user);
}

/** Looks up a user record by email without a password check (server-side only). */
export function findUserByEmail(email: string): AuthUser | null {
  if (typeof email !== "string") return null;
  const user = USERS[email.trim().toLowerCase()];
  return user ? toAuthUser(user) : null;
}

/** Total number of accounts. */
export const ACCOUNT_COUNT = Object.keys(USERS).length;
