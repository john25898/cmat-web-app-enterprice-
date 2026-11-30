/**
 * Route guard.
 *
 * Every `/api/*` endpoint except the auth endpoints requires a valid signed
 * session cookie. This keeps the seed helper and any future data endpoints from
 * being callable by anyone who finds the URL.
 *
 * Next.js 16 renamed the `middleware` file convention to `proxy`.
 */

import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE, readSessionToken } from "@/lib/session";

const PUBLIC_API_PATHS = [
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/me",
  // Platform health check — reachable without a session so Render can poll it.
  // It exposes only an ok/durable flag; `?detail=1` performs its own session
  // and role check inside the route.
  "/api/health",
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (PUBLIC_API_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  const user = await readSessionToken(
    request.cookies.get(SESSION_COOKIE)?.value,
  );

  if (user) return NextResponse.next();

  return NextResponse.json(
    { error: "Authentication required." },
    { status: 401 },
  );
}

export const config = {
  matcher: ["/api/:path*"],
};
