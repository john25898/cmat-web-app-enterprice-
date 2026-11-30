import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";

// ─── First-party shared store ───────────────────────────────────────────────
// The app used to sync timesheets / leave requests through Supabase. The
// project it pointed at no longer resolves, so every push and pull failed
// silently and each browser could only ever see its own localStorage. That
// made the staff -> facility in-charge handoff impossible: a timesheet
// submitted on the staff member's device never reached the approver.
//
// This module gives every signed-in user the SAME data, served by our own API
// routes (guarded by proxy.ts) and persisted as JSON files on the server.
//
// Storage location: CHAK_DATA_DIR, or <cwd>/.data by default. On a host with an
// ephemeral filesystem (e.g. a free Render web service) the files survive for
// the life of the instance; mount a persistent disk and set CHAK_DATA_DIR to
// keep them across redeploys.
// ─────────────────────────────────────────────────────────────────────────────

const DATA_DIR = process.env.CHAK_DATA_DIR
  ? path.resolve(process.env.CHAK_DATA_DIR)
  : path.join(process.cwd(), ".data");

export const COLLECTIONS = [
  "timesheets",
  "leave_requests",
  "employees",
  "hr_employee_changes",
] as const;

export type Collection = (typeof COLLECTIONS)[number];

export function isCollection(value: string): value is Collection {
  return (COLLECTIONS as readonly string[]).includes(value);
}

function fileFor(collection: Collection): string {
  return path.join(DATA_DIR, `${collection}.json`);
}

// Serialise every write so two concurrent requests cannot clobber each other.
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Read every record in a collection (empty array when the file is absent). */
export async function readCollection<T = any>(
  collection: Collection,
): Promise<T[]> {
  try {
    const raw = await fs.readFile(fileFor(collection), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Merge `records` into a collection by `id` (union semantics — nothing is ever
 * deleted, so a stale client can never wipe another user's submissions).
 * Returns the number of genuinely new records.
 */
export async function upsertCollection(
  collection: Collection,
  records: any[],
): Promise<number> {
  if (!Array.isArray(records) || records.length === 0) return 0;

  return enqueue(async () => {
    const existing = await readCollection(collection);
    const byId = new Map<string, any>();

    for (const r of existing) {
      if (r && r.id != null) byId.set(String(r.id), r);
    }

    let added = 0;
    for (const r of records) {
      if (!r || r.id == null) continue;
      const key = String(r.id);
      if (!byId.has(key)) added += 1;
      byId.set(key, r);
    }

    await fs.mkdir(DATA_DIR, { recursive: true });
    const target = fileFor(collection);
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(Array.from(byId.values())), "utf8");
    await fs.rename(tmp, target);

    return added;
  });
}
