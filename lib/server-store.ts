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
// ── Durability ──
// The files live at CHAK_DATA_DIR, or <cwd>/.data when unset. On a host with an
// ephemeral filesystem (Render, Heroku, Cloud Run, ...) that default is wiped
// on every deploy and restart, which silently deletes every submitted
// timesheet. `describeStore()` classifies the current setup as "durable" or
// "ephemeral", `ensureStoreReady()` prints a loud warning for the latter, and
// `GET /api/health` reports it so a bad deploy fails loudly instead of quietly
// losing data. Production needs a persistent disk with CHAK_DATA_DIR pointing
// at its mount — see render.yaml.
// ─────────────────────────────────────────────────────────────────────────────

/** Hosts whose default filesystem does NOT survive a redeploy. */
const EPHEMERAL_HOSTS: ReadonlyArray<readonly [string, string]> = [
  ["RENDER", "Render"],
  ["DYNO", "Heroku"],
  ["FLY_APP_NAME", "Fly.io"],
  ["VERCEL", "Vercel"],
  ["K_SERVICE", "Google Cloud Run"],
  ["AWS_LAMBDA_FUNCTION_NAME", "AWS Lambda"],
];

/** Paths that are conventionally a mounted volume rather than the app image. */
const PERSISTENT_MOUNTS = [
  "/data",
  "/var/data",
  "/mnt",
  "/storage",
  "/rails/storage",
];

const APP_ROOT = process.cwd();
const CONFIGURED_DATA_DIR = process.env.CHAK_DATA_DIR?.trim() ?? "";

// The `turbopackIgnore` hints stop the bundler from tracing filesystem paths
// that are resolved at runtime (CHAK_DATA_DIR points at a mounted disk, which
// is outside the project). Without them Turbopack traces the whole project.
const DATA_DIR = CONFIGURED_DATA_DIR
  ? path.resolve(/*turbopackIgnore: true*/ CONFIGURED_DATA_DIR)
  : path.join(/*turbopackIgnore: true*/ APP_ROOT, ".data");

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

// ─── Durability detection ───────────────────────────────────────────────────

export type StoreMode = "durable" | "ephemeral";

export type StoreDescription = {
  /** Absolute path the records are written to. */
  dir: string;
  /** Whether CHAK_DATA_DIR was supplied by the environment. */
  configured: boolean;
  mode: StoreMode;
  /** Detected hosting platform, or null for a plain machine. */
  host: string | null;
  /** Mounted volume the directory sits on, when one is recognised. */
  mount: string | null;
  /** Human-readable justification for `mode`. */
  reason: string;
  /** True when the operator explicitly accepted ephemeral storage. */
  acknowledged: boolean;
};

/** True when `child` is `parent` or lives beneath it. */
function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** The persistent mount `dir` sits on, if any. */
function mountFor(dir: string): string | null {
  for (const mount of PERSISTENT_MOUNTS) {
    if (isInside(dir, mount)) return mount;
  }
  return null;
}

/**
 * Classify the current storage setup without touching the filesystem.
 *
 * Only positive evidence of durability counts as "durable"; anything running
 * on a known-ephemeral host with the default in-bundle directory is reported
 * as "ephemeral" so the failure is visible before data is lost.
 */
export function describeStore(): StoreDescription {
  const host =
    EPHEMERAL_HOSTS.find(([key]) => Boolean(process.env[key]))?.[1] ?? null;
  const insideApp = isInside(DATA_DIR, APP_ROOT);
  const mount = mountFor(DATA_DIR);
  const acknowledged = process.env.CHAK_ALLOW_EPHEMERAL_STORE === "1";

  const base = {
    dir: DATA_DIR,
    configured: Boolean(CONFIGURED_DATA_DIR),
    host,
    mount,
    acknowledged,
  };

  if (mount) {
    return {
      ...base,
      mode: "durable",
      reason: `CHAK_DATA_DIR is on the disk mounted at ${mount}`,
    };
  }
  if (CONFIGURED_DATA_DIR && !insideApp) {
    return {
      ...base,
      mode: "durable",
      reason: "CHAK_DATA_DIR lives outside the application bundle",
    };
  }
  if (!host) {
    return {
      ...base,
      mode: "durable",
      reason: "local filesystem — no ephemeral host detected",
    };
  }
  if (acknowledged) {
    return {
      ...base,
      mode: "ephemeral",
      reason: `${host} filesystem is ephemeral; data loss on redeploy accepted via CHAK_ALLOW_EPHEMERAL_STORE=1`,
    };
  }
  return {
    ...base,
    mode: "ephemeral",
    reason: `running on ${host} but the data directory is inside the application bundle and is not a mounted disk`,
  };
}

let warned = false;

function warnIfEphemeral(desc: StoreDescription): void {
  if (warned || desc.mode === "durable" || desc.acknowledged) return;
  warned = true;
  const rule = "─".repeat(76);
  console.warn(
    [
      "",
      rule,
      "[server-store] EPHEMERAL STORAGE — TIMESHEETS WILL BE LOST ON DEPLOY",
      `Writing to: ${desc.dir}`,
      `Detected  : ${desc.host}`,
      `Reason    : ${desc.reason}`,
      "",
      "Every deploy and every instance restart deletes this directory, taking",
      "all submitted timesheets and leave requests with it.",
      "",
      "Fix: attach a persistent disk and set CHAK_DATA_DIR to its mount path.",
      "This repo ships render.yaml, which mounts a 1 GB disk at /var/data.",
      "Check the live status at GET /api/health?detail=1.",
      rule,
      "",
    ].join("\n"),
  );
}

let ready: Promise<void> | null = null;

/** Create the data directory (once per process) and warn if it is ephemeral. */
export function ensureStoreReady(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const desc = describeStore();
      warnIfEphemeral(desc);
      try {
        await fs.mkdir(desc.dir, { recursive: true });
      } catch (error) {
        console.error(
          `[server-store] cannot create data directory ${desc.dir}:`,
          error,
        );
      }
    })();
  }
  return ready;
}

export type StoreProbe = {
  ok: boolean;
  readable: boolean;
  latencyMs: number;
  error?: string;
};

let probeCache: { at: number; value: StoreProbe } | null = null;

/**
 * Write, read back and delete a small probe file. Verifies the directory is
 * genuinely usable rather than merely existing. Cached briefly so a platform
 * health check cannot turn into a busy loop.
 */
export async function probeStore(ttlMs = 10_000): Promise<StoreProbe> {
  if (probeCache && Date.now() - probeCache.at < ttlMs) {
    return probeCache.value;
  }

  const startedAt = Date.now();
  const payload = `probe ${Date.now()}`;
  const file = path.join(DATA_DIR, `.probe-${process.pid}`);

  let value: StoreProbe;
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(file, payload, "utf8");
    const roundTrip = await fs.readFile(file, "utf8");
    await fs.unlink(file);
    value = {
      ok: roundTrip === payload,
      readable: roundTrip.length > 0,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    value = {
      ok: false,
      readable: false,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  probeCache = { at: Date.now(), value };
  return value;
}

/** Record count per collection, for diagnostics and backups. */
export async function storeStats(): Promise<Record<Collection, number>> {
  const counts = {} as Record<Collection, number>;
  await Promise.all(
    COLLECTIONS.map(async (collection) => {
      counts[collection] = (await readCollection(collection)).length;
    }),
  );
  return counts;
}

/** Every collection, keyed by name — used by the backup endpoint. */
export async function readAllCollections(): Promise<
  Record<Collection, unknown[]>
> {
  const out = {} as Record<Collection, unknown[]>;
  await Promise.all(
    COLLECTIONS.map(async (collection) => {
      out[collection] = await readCollection(collection);
    }),
  );
  return out;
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
  await ensureStoreReady();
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
