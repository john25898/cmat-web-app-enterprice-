import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { SESSION_COOKIE, readSessionToken } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const store = await cookies();
  const user = await readSessionToken(store.get(SESSION_COOKIE)?.value);
  return NextResponse.json({ user });
}
