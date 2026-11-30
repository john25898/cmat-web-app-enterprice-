/**
 * Signed session cookie helpers.
 *
 * Uses a JWT (HS256) signed with `AUTH_SECRET`, so the cookie is stateless and
 * cannot be forged by editing client storage. This module runs in both the Node
 * and Edge runtimes, so it does not import `server-only` and must never import
 * anything Node-specific.
 */

import { SignJWT, jwtVerify } from "jose";

import type { AuthUser, UserRole } from "./auth";

export const SESSION_COOKIE = "chak_session";

/** Session lifetime in seconds (7 days). */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

const FALLBACK_SECRET = "chak-timesheet-portal-dev-secret-change-me";

function secretKey(): Uint8Array {
  const raw = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!raw) {
    console.warn(
      "[session] AUTH_SECRET is not set. Falling back to a built-in development " +
        "secret. Set AUTH_SECRET in your environment before deploying.",
    );
    return new TextEncoder().encode(FALLBACK_SECRET);
  }
  return new TextEncoder().encode(raw);
}

export async function createSessionToken(user: AuthUser): Promise<string> {
  const payload = {
    sub: user.email,
    name: user.name,
    role: user.role,
    facility: user.facility,
    county: user.county,
    jobTitle: user.jobTitle,
    phone: user.phone,
    idNumber: user.idNumber ?? "",
  };

  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setIssuer("chak-timesheet-portal")
    .setAudience("chak-timesheet-portal")
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(secretKey());
}

export async function readSessionToken(
  token: string | undefined | null,
): Promise<AuthUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      issuer: "chak-timesheet-portal",
      audience: "chak-timesheet-portal",
      algorithms: ["HS256"],
    });
    if (!payload.sub || !payload.role) return null;
    return {
      email: String(payload.sub),
      name: String(payload.name ?? ""),
      role: payload.role as UserRole,
      facility: String(payload.facility ?? ""),
      county: String(payload.county ?? ""),
      jobTitle: String(payload.jobTitle ?? ""),
      phone: String(payload.phone ?? ""),
      idNumber: payload.idNumber ? String(payload.idNumber) : undefined,
    };
  } catch {
    return null;
  }
}

/** Cookie attributes shared by the login and logout routes. */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MAX_AGE,
};
