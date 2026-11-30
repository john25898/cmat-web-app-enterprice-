/**
 * Storage readiness check.
 *
 * Answers one question: if this process redeployed right now, would the
 * submitted timesheets survive?
 *
 * Usage:
 *   node scripts/verify-store.mjs                     # exits 1 if ephemeral
 *   node scripts/verify-store.mjs --verbose           # + per-collection counts
 *   node scripts/verify-store.mjs --allow-ephemeral    # exit 0 on ack'd ephemeral
 *
 * Exits 0 when the store is durable and writable, or when storage is ephemeral
 * but the operator both set CHAK_ALLOW_EPHEMERAL_STORE=1 and passed
 * --allow-ephemeral (explicit consent, required for consciously accepted risk).
 * Exits 1 when it is ephemeral (or unwritable) and not explicitly accepted.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

// Mirrors lib/server-store.ts so this check needs no TypeScript toolchain.
const EPHEMERAL_HOSTS = [
  ["RENDER", "Render"],
  ["DYNO", "Heroku"],
  ["FLY_APP_NAME", "Fly.io"],
  ["VERCEL", "Vercel"],
  ["K_SERVICE", "Google Cloud Run"],
  ["AWS_LAMBDA_FUNCTION_NAME", "AWS Lambda"],
];

const PERSISTENT_MOUNTS = [
  "/data",
  "/var/data",
  "/mnt",
  "/storage",
  "/rails/storage",
];

const COLLECTIONS = [
  "timesheets",
  "leave_requests",
  "employees",
  "hr_employee_changes",
];

const VERBOSE = process.argv.includes("--verbose");
const ALLOW_EPHEMERAL = process.argv.includes("--allow-ephemeral");

const configured = (process.env.CHAK_DATA_DIR ?? "").trim();
const dir = configured ? path.resolve(configured) : path.join(ROOT, ".data");

// Mirrors REMOTE_ENABLED in lib/server-store.ts.
const remoteUrl = (
  process.env.SUPABASE_URL ??
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  ""
)
  .trim()
  .replace(/\/+$/, "");
const remoteKey = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  process.env.SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  ""
).trim();
const remote = Boolean(remoteUrl && remoteKey);

const isInside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

const mountFor = (target) =>
  PERSISTENT_MOUNTS.find((mount) => isInside(target, mount)) ?? null;

const host = EPHEMERAL_HOSTS.find(([key]) => process.env[key])?.[1] ?? null;
const mount = mountFor(dir);
const insideApp = isInside(dir, ROOT);
const acknowledged = process.env.CHAK_ALLOW_EPHEMERAL_STORE === "1";

let durable = false;
let reason = "";

if (remote) {
  durable = true;
  reason = "records are stored in Supabase Postgres (unaffected by redeploys)";
} else if (mount) {
  durable = true;
  reason = `on the disk mounted at ${mount}`;
} else if (configured && !insideApp) {
  durable = true;
  reason = "CHAK_DATA_DIR is outside the application bundle";
} else if (!host) {
  durable = true;
  reason = "local filesystem — no ephemeral host detected";
} else if (acknowledged) {
  durable = false;
  reason = `${host} filesystem is ephemeral (acknowledged via CHAK_ALLOW_EPHEMERAL_STORE=1)`;
} else {
  durable = false;
  reason = `running on ${host} but the data directory is inside the application bundle`;
}

// ── Probe ─────────────────────────────────────────────────────────────────
let writable = false;
let probeError = null;
let remoteCounts = null;

if (remote) {
  try {
    remoteCounts = {};
    for (const collection of COLLECTIONS) {
      const response = await fetch(
        `${remoteUrl}/rest/v1/${collection}?select=id`,
        {
          headers: {
            apikey: remoteKey,
            authorization: `Bearer ${remoteKey}`,
          },
          signal: AbortSignal.timeout(20_000),
        },
      );
      if (!response.ok) {
        throw new Error(
          `${collection} -> ${response.status} ${(await response.text()).slice(0, 200)}`,
        );
      }
      remoteCounts[collection] = (await response.json()).length;
    }
    writable = true;
  } catch (error) {
    probeError = error instanceof Error ? error.message : String(error);
  }
} else {
  const probeFile = path.join(dir, `.verify-probe-${process.pid}`);
  const payload = `probe ${Date.now()}`;
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(probeFile, payload, "utf8");
    writable = (await fs.readFile(probeFile, "utf8")) === payload;
    await fs.unlink(probeFile);
  } catch (error) {
    probeError = error instanceof Error ? error.message : String(error);
  }
}

// ── Report ────────────────────────────────────────────────────────────────
console.log("CHAK timesheet store");
console.log(`  backend   : ${remote ? "supabase" : "files"}`);
console.log(`  directory : ${remote ? "(remote database)" : dir}`);
console.log(
  `  source    : ${remote ? "SUPABASE_URL + key" : configured ? "CHAK_DATA_DIR" : "default (<project>/.data)"}`,
);
console.log(`  platform  : ${host ?? "local / unknown"}`);
console.log(`  mount     : ${mount ?? "none detected"}`);
console.log(`  writable  : ${writable ? "yes" : "NO"}`);
console.log(`  durable   : ${durable ? "yes" : "NO"} — ${reason}`);
if (probeError) console.log(`  error     : ${probeError}`);

if (VERBOSE) {
  console.log("\n  collections:");
  if (remote) {
    for (const collection of COLLECTIONS) {
      const count = remoteCounts?.[collection];
      console.log(
        `    ${collection.padEnd(20)} ${count == null ? "—" : `${count} record(s)`}`,
      );
    }
  } else {
    for (const collection of COLLECTIONS) {
      const file = path.join(dir, `${collection}.json`);
      try {
        const parsed = JSON.parse(await fs.readFile(file, "utf8"));
        console.log(
          `    ${collection.padEnd(20)} ${Array.isArray(parsed) ? parsed.length : 0} record(s)`,
        );
      } catch {
        console.log(`    ${collection.padEnd(20)} —`);
      }
    }
  }
}

if (!writable) {
  console.error(
    "\n✗ the data directory is not writable — submissions will fail.",
  );
  process.exit(1);
}

if (!durable) {
  if (acknowledged) {
    console.warn(
      [
        "",
        "⚠ storage is EPHEMERAL (acknowledged via CHAK_ALLOW_EPHEMERAL_STORE=1).",
        "  A redeploy still deletes every submitted timesheet — this check fails",
        "  on purpose. Pass --allow-ephemeral to treat the acknowledgement as",
        "  consent and exit 0.",
      ].join("\n"),
    );
    process.exit(ALLOW_EPHEMERAL ? 0 : 1);
  }

  console.error(
    [
      "",
      "✗ storage is EPHEMERAL — a redeploy deletes every submitted timesheet.",
      "",
      "  Fix (any plan): point the app at Supabase by setting SUPABASE_URL and",
      "      SUPABASE_ANON_KEY.",
      "  Fix (paid plan): attach a persistent disk and set CHAK_DATA_DIR to its",
      "      mount. render.yaml mounts 1 GB at /var/data:",
      "          CHAK_DATA_DIR=/var/data",
      "",
      "  If you accept the risk, set CHAK_ALLOW_EPHEMERAL_STORE=1.",
    ].join("\n"),
  );
  process.exit(1);
}

console.log("\n✓ storage is durable and writable.");
