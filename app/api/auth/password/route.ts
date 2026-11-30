import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { changePassword } from "@/lib/auth-server";
import { SESSION_COOKIE, readSessionToken } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/password
 *
 * Body: { currentPassword, newPassword }
 *
 * The caller must already hold a valid session — `proxy.ts` rejects anonymous
 * requests to anything outside PUBLIC_API_PATHS, and the email is read from the
 * signed cookie rather than from the body so a user can only ever change their
 * own password.
 */
export async function POST(request: Request) {
  const store = await cookies();
  const user = await readSessionToken(store.get(SESSION_COOKIE)?.value);

  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body." },
      { status: 400 },
    );
  }

  const { currentPassword, newPassword } = (body ?? {}) as {
    currentPassword?: unknown;
    newPassword?: unknown;
  };

  const result = await changePassword(user.email, currentPassword, newPassword);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, field: result.field },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    persisted: result.persisted,
    message: result.persisted
      ? "Your password has been changed."
      : "Your password has been changed, but this server's storage is not persistent — it may revert when the service restarts. Contact Program HR.",
  });
}
