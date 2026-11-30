import { NextRequest, NextResponse } from "next/server";

import { describeStore, readAllCollections } from "@/lib/server-store";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";

/**
 * Full export of the shared store as a single downloadable JSON file.
 *
 *   GET /api/store/backup   -> attachment: chak-store-<timestamp>.json
 *
 * Supervisor-only. This is the safety net for hosts whose filesystem is
 * ephemeral: take a snapshot before a deploy and it can be replayed into a new
 * instance. It also makes the "nothing is ever deleted" promise auditable.
 *
 * Note the route lives at a static segment, so it takes precedence over
 * /api/store/[collection] rather than being parsed as collection "backup".
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPERVISOR_ROLES = new Set(["county_rep", "program_hr", "finance"]);

export async function GET(req: NextRequest) {
  const user = await readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }
  if (!SUPERVISOR_ROLES.has(user.role)) {
    return NextResponse.json(
      { error: "Supervisor role required to export the store." },
      { status: 403 },
    );
  }

  const collections = await readAllCollections();
  const store = describeStore();
  const takenAt = new Date().toISOString();

  const payload = {
    exportedAt: takenAt,
    exportedBy: user.email,
    warning:
      store.mode === "durable"
        ? undefined
        : "Source store reported ephemeral storage; keep this file.",
    store: { dir: store.dir, mode: store.mode, host: store.host },
    collections,
  };

  const filename = `chak-store-${takenAt.replace(/[:.]/g, "-")}.json`;

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
