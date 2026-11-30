import { NextRequest, NextResponse } from "next/server";

import {
  describeStore,
  ensureStoreReady,
  probeStore,
  storeStats,
} from "@/lib/server-store";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

/**
 * Health and storage probe.
 *
 * Point the platform health check here (see `healthCheckPath` in render.yaml).
 *
 *   GET /api/health            liveness + durability flag. Unauthenticated so a
 *                              platform probe can reach it; reveals no paths.
 *   GET /api/health?detail=1   full storage diagnostics. Requires a signed-in
 *                              supervisor (county_rep / program_hr / finance).
 *
 * Returns 503 when the data directory cannot be written, so a deploy that lost
 * its persistent disk fails the health check instead of silently accepting
 * timesheets it will later delete.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPERVISOR_ROLES = new Set(["county_rep", "program_hr", "finance"]);

const NO_STORE = { "cache-control": "no-store" } as const;

export async function GET(req: NextRequest) {
  // Memoised: creates the data directory and prints the ephemeral-storage
  // warning once per process, so the platform's health check is enough to
  // surface a lost disk in the deploy log even before any user signs in.
  await ensureStoreReady();

  const store = describeStore();
  const detail = req.nextUrl.searchParams.get("detail") === "1";

  if (!detail) {
    // Cheap liveness: probe is cached inside probeStore(), so a 5s platform
    // health check costs at most one tiny write every 10 seconds.
    const probe = await probeStore();
    return NextResponse.json(
      {
        ok: probe.ok,
        durable: store.mode === "durable",
        uptimeSeconds: Math.round(process.uptime()),
      },
      { status: probe.ok ? 200 : 503, headers: NO_STORE },
    );
  }

  const user = await readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }
  if (!SUPERVISOR_ROLES.has(user.role)) {
    return NextResponse.json(
      { error: "Supervisor role required for storage diagnostics." },
      { status: 403 },
    );
  }

  const [probe, counts] = await Promise.all([probeStore(0), storeStats()]);

  return NextResponse.json(
    {
      ok: probe.ok,
      uptimeSeconds: Math.round(process.uptime()),
      node: process.version,
      store: {
        ...store,
        durable: store.mode === "durable",
        writable: probe.ok,
        readable: probe.readable,
        latencyMs: probe.latencyMs,
        error: probe.error ?? null,
        counts,
      },
    },
    { status: probe.ok ? 200 : 503, headers: NO_STORE },
  );
}
