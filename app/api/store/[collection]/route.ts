import { NextRequest, NextResponse } from "next/server";
import {
  deleteRecords,
  describeStore,
  isCollection,
  readCollection,
  upsertCollection,
} from "@/lib/server-store";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";
import rosterData from "@/data/roster.json";
import { READ_ONLY_ROLES, type AuthUser } from "@/lib/auth";

// Shared data store for timesheets, leave requests and the staff mirror.
// Auth is enforced by proxy.ts (see PUBLIC_API_PATHS there), so only a caller
// holding a valid `chak_session` cookie can read or write.
//
//   GET    /api/store/<collection>              -> { records: [...] }
//   POST   /api/store/<collection> { records }  -> { ok, accepted }
//   DELETE /api/store/<collection> { ids }      -> { ok, deleted: [...] }
//
// Reads are scoped to the caller: staff only get their own records, a facility
// in-charge only gets their facility's, a county representative only gets
// submitted records inside their own county, and HR and finance roles get the
// full pipeline they approve.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ collection: string }> };

function norm(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Facility → County, for legacy records that predate `staffCounty`. */
const FACILITY_COUNTY: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  Object.values(rosterData as unknown as Record<string, any>).forEach((u) => {
    const facility = norm(u?.facility);
    if (facility && u?.county && !map[facility]) map[facility] = norm(u.county);
  });
  return map;
})();

/** Resolve a timesheet's county from its own field, else its facility. */
function countyOf(record: any): string {
  const own = norm(record?.staffCounty);
  if (own) return own;
  return FACILITY_COUNTY[norm(record?.facility)] ?? "";
}

async function currentUser(req: NextRequest): Promise<AuthUser | null> {
  return readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
}

/** Restrict a collection to what the caller is entitled to see. */
function scopeForUser(
  collection: string,
  records: any[],
  user: AuthUser,
): any[] {
  // The staff mirror is non-sensitive directory data (also shipped in the
  // public roster file) and is used by approver views only.
  if (collection === "employees") {
    return user.role === "staff" ? [] : records;
  }

  switch (user.role) {
    case "staff": {
      const mine = norm(user.email);
      return records.filter((r) => norm(r?.staffEmail) === mine);
    }
    case "facility_incharge": {
      const facility = norm(user.facility);
      if (!facility) return [];
      return records.filter((r) => norm(r?.facility) === facility);
    }
    case "county_rep": {
      // Oversight only: their own county, and only records staff have already
      // submitted. Drafts never leave the author's device, so a rep cannot see
      // work in progress. The county comes from the signed session, not from
      // the request, so it cannot be widened.
      const county = norm(user.county);
      if (!county) return [];
      return records.filter(
        (r) => norm(r?.status) !== "draft" && countyOf(r) === county,
      );
    }
    default:
      // program_hr and finance approve across facilities.
      return records;
  }
}

export async function GET(req: NextRequest, ctx: Ctx) {
  const { collection } = await ctx.params;

  if (!isCollection(collection)) {
    return NextResponse.json({ error: "Unknown collection." }, { status: 404 });
  }

  const user = await currentUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const records = scopeForUser(
    collection,
    await readCollection(collection),
    user,
  );
  return NextResponse.json({
    records,
    // Lets the client warn when the host would drop this data on redeploy.
    durable: describeStore().mode === "durable",
  });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { collection } = await ctx.params;

  if (!isCollection(collection)) {
    return NextResponse.json({ error: "Unknown collection." }, { status: 404 });
  }

  const user = await currentUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  // A read-only role must never be able to write through the API, even though
  // its UI offers no write affordance.
  if (READ_ONLY_ROLES.includes(user.role)) {
    return NextResponse.json(
      { error: "This role has read-only access." },
      { status: 403 },
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const records = Array.isArray(body?.records)
    ? body.records
    : Array.isArray(body)
      ? body
      : [];

  if (records.length === 0) {
    return NextResponse.json({ ok: true, accepted: 0 });
  }

  if (records.length > 5000) {
    return NextResponse.json(
      { error: "Too many records in a single request." },
      { status: 413 },
    );
  }

  const accepted = await upsertCollection(collection, records);
  return NextResponse.json({
    ok: true,
    accepted,
    durable: describeStore().mode === "durable",
  });
}

/**
 * Permanently delete records by id.
 *
 * Restricted to Program HR: it is the only role that owns the record set as a
 * whole. The caller has to name the exact ids (no filters, no "delete all"), so
 * this cannot be used to wipe a collection by accident. DELETE is routed through
 * the same store the app reads, which means it works whether the records sit in
 * files or in the remote database — the reason the old file-only housekeeping
 * task quietly removed nothing.
 */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { collection } = await ctx.params;

  if (!isCollection(collection)) {
    return NextResponse.json({ error: "Unknown collection." }, { status: 404 });
  }

  const user = await currentUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  if (user.role !== "program_hr") {
    return NextResponse.json(
      { error: "Only Program HR can delete records." },
      { status: 403 },
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const ids = Array.isArray(body?.ids)
    ? body.ids.map((id: unknown) => String(id ?? "").trim()).filter(Boolean)
    : [];

  if (ids.length === 0) {
    return NextResponse.json(
      { error: "Provide the ids to delete." },
      { status: 400 },
    );
  }
  if (ids.length > 50) {
    return NextResponse.json(
      { error: "Delete at most 50 records per request." },
      { status: 413 },
    );
  }

  const deleted = await deleteRecords(collection, ids);
  return NextResponse.json({
    ok: true,
    deleted,
    notFound: ids.filter((id: string) => !deleted.includes(id)),
    remaining: (await readCollection(collection)).length,
  });
}
