/**
 * Canonicalise facility names across every data source.
 *
 * Why this exists
 * ---------------
 * Timesheet routing is decided by comparing a staff member's `facility` with a
 * facility in-charge's `facility`. Roster data was imported from spreadsheets,
 * so the same site could be stored under two spellings. Example found in
 * production data:
 *
 *     "Nyambene Sub County Hospital"   -> 9 staff, 0 in-charge
 *     "nyambene Sub County Hospital"   -> 1 staff, 1 in-charge
 *
 * That split meant 9 Nyambene staff submitted timesheets that no in-charge
 * could ever see. `normalizeFacility()` in lib/utils.ts now compares
 * case/whitespace-insensitively, but relying on that for every comparison is
 * fragile, so this script repairs the underlying data once.
 *
 * Usage
 * -----
 *   node scripts/normalize-facilities.mjs --dry-run   # report only
 *   node scripts/normalize-facilities.mjs             # apply
 *
 * Safe to re-run: once names are canonical this is a no-op.
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = process.env.CHAK_DATA_DIR
  ? path.resolve(process.env.CHAK_DATA_DIR)
  : path.join(ROOT, ".data");

const DRY_RUN = process.argv.includes("--dry-run");

/** Collapse whitespace and case so two spellings of one site collapse to a key. */
const norm = (v) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Explicit repairs for names that differ by more than case/whitespace.
 * Keys and values are compared after `norm()`.
 */
const EXPLICIT = new Map([
  // "-ensaryensary" is a duplicated suffix from the source spreadsheet.
  ["dallas dispensaryensary", "Dallas Dispensary"],
  ["nthambiro dispensaryensary", "Nthambiro Dispensary"],
  ["kiamuringa dispensaryensary", "Kiamuringa Dispensary"],
  ["kaanwa dispensaryensary", "Kaanwa Dispensary"],
  ["olbolosat dispensaryensary", "Olbolosat Dispensary"],
]);

/** Read a JSON file, returning null when it does not exist. */
function readJson(file) {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

/**
 * Flatten a collection to [{ file, key, record }], supporting both shapes used
 * in this repo: an object keyed by email (users.json, roster.json) and an array
 * of records (timesheets.json, leave_requests.json).
 */
function loadCollections(files) {
  const entries = [];
  // Keep hold of the parsed document per file so mutations are written back
  // from memory. Re-reading from disk later would discard everything above.
  const parsed = new Map();
  for (const file of files) {
    const json = readJson(file);
    if (!json) continue;
    parsed.set(file, json);
    if (Array.isArray(json)) {
      json.forEach((record, i) => {
        if (record && typeof record === "object" && record.facility != null) {
          entries.push({ file, key: i, record });
        }
      });
    } else {
      for (const [key, record] of Object.entries(json)) {
        if (record && typeof record === "object" && record.facility != null) {
          entries.push({ file, key, record });
        }
      }
    }
  }
  return { entries, parsed };
}

const FILES = [
  path.join(ROOT, "data", "users.json"),
  path.join(ROOT, "data", "roster.json"),
  path.join(DATA_DIR, "timesheets.json"),
  path.join(DATA_DIR, "leave_requests.json"),
];

const { entries, parsed } = loadCollections(FILES);
if (entries.length === 0) {
  console.log("no records with a facility field found — nothing to do");
  process.exit(0);
}

// ── Step 1: decide the canonical spelling for each normalized key ──────────
// The most frequently used spelling wins, because a lone typo should lose to
// the majority. Explicit repairs always win outright.
const counts = new Map(); // normKey -> Map(literal -> count)
for (const { record } of entries) {
  const key = norm(record.facility);
  if (!key) continue;
  if (!counts.has(key)) counts.set(key, new Map());
  const literals = counts.get(key);
  const literal = String(record.facility).replace(/\s+/g, " ").trim();
  literals.set(literal, (literals.get(literal) ?? 0) + 1);
}

const canonical = new Map(); // normKey -> canonical literal
for (const [key, literals] of counts) {
  if (EXPLICIT.has(key)) {
    canonical.set(key, EXPLICIT.get(key));
    continue;
  }
  const best = [...literals.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )[0];
  canonical.set(key, best[0]);
}

// ── Step 2: rewrite, collecting a per-file change report ───────────────────
const changes = [];
const touched = new Set();

for (const { file, key, record } of entries) {
  const normKey = norm(record.facility);
  const target = canonical.get(normKey);
  if (!target || target === record.facility) continue;
  changes.push({
    file: path.relative(ROOT, file),
    key,
    from: record.facility,
    to: target,
    name: record.name ?? record.staffName ?? record.staffEmail ?? "",
  });
  record.facility = target;
  touched.add(file);
}

// ── Step 3: persist ───────────────────────────────────────────────────────
if (!DRY_RUN) {
  for (const file of touched) {
    writeJson(file, parsed.get(file));
  }
}

// ── Step 4: report ────────────────────────────────────────────────────────
if (changes.length === 0) {
  console.log("✓ all facility names already canonical — no changes");
} else {
  console.log(
    `${DRY_RUN ? "would update" : "updated"} ${changes.length} record(s):\n`,
  );
  const byPair = new Map();
  for (const c of changes) {
    const pair = `${JSON.stringify(c.from)}  ->  ${JSON.stringify(c.to)}`;
    const list = byPair.get(pair) ?? [];
    list.push(`${c.file}:${c.key}`);
    byPair.set(pair, list);
  }
  for (const [pair, keys] of byPair) {
    console.log(`  ${pair}`);
    console.log(`      ${keys.length} record(s)`);
    for (const k of keys.slice(0, 4)) console.log(`        ${k}`);
    if (keys.length > 4) console.log(`        … +${keys.length - 4} more`);
  }
  if (DRY_RUN) console.log("\n(dry run — nothing written; re-run without --dry-run)");
}

// ── Step 5: assert every staffed facility now has an in-charge ────────────
const roster = readJson(path.join(ROOT, "data", "roster.json")) ?? {};
const staffed = new Map();
const incharge = new Set();
for (const rec of Object.values(roster)) {
  const raw = rec?.facility;
  if (!norm(raw)) continue;
  const name = EXPLICIT.get(norm(raw)) ?? canonical.get(norm(raw)) ?? String(raw);
  if (/incharge/i.test(String(rec?.role))) incharge.add(name);
  else staffed.set(name, (staffed.get(name) ?? 0) + 1);
}

const orphans = [...staffed.entries()].filter(([name]) => !incharge.has(name));
console.log(
  `\ncoverage: ${staffed.size} staffed facilities, ${incharge.size} in-charge facilities`,
);
if (orphans.length === 0) {
  console.log("✓ every staffed facility has a matching facility_incharge");
} else {
  console.log(`✗ ${orphans.length} staffed facility(ies) have no in-charge:`);
  for (const [name, count] of orphans) {
    console.log(`    ${JSON.stringify(name)} — ${count} staff`);
  }
  process.exitCode = 1;
}
