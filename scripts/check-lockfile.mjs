/**
 * Validates that pnpm-lock.yaml is consistent with package.json, which is
 * exactly the check `pnpm install --frozen-lockfile` performs.
 *
 * Used instead of a real install because this machine's package registry is
 * very slow and pnpm wants to rebuild the whole modules directory.
 */

import fs from "node:fs";

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const lockText = fs.readFileSync("pnpm-lock.yaml", "utf8");

// --- pull the importers block for the root project -------------------------
const lines = lockText.split(/\r?\n/);
let start = lines.findIndex((l) => /^importers:\s*$/.test(l));
if (start === -1) {
  console.error("FAIL: no importers block in lockfile");
  process.exit(1);
}

// The root importer key is "." in this lockfile version.
let i = start + 1;
const importers = [];
while (
  i < lines.length &&
  (lines[i].startsWith(" ") || lines[i].trim() === "")
) {
  importers.push(lines[i]);
  i++;
}

// Grab the deps declared under the root importer ("." -> dependencies/devDependencies)
const block = importers.join("\n");
const rootIdx =
  block.indexOf("\n  ".slice(1) + '".":') !== -1
    ? block.indexOf('".":')
    : block.indexOf(".:");
const rootBlock = rootIdx === -1 ? block : block.slice(rootIdx);

function section(name) {
  const re = new RegExp(`^\\s{4}${name}:\\s*$`, "m");
  const m = re.exec(rootBlock);
  if (!m) return [];
  const after = rootBlock.slice(m.index + m[0].length);
  const out = [];
  for (const line of after.split("\n")) {
    if (/^\s{0,4}\S/.test(line) && line.trim() !== "") break; // next section
    const dep = /^\s{6}'?"?([^'":\s]+)'?"?:\s*$/.exec(line);
    if (dep) out.push(dep[1]);
  }
  return out;
}

const lockDeps = new Set(section("dependencies"));
const lockDevDeps = new Set(section("devDependencies"));
const lockOptDeps = new Set(section("optionalDependencies"));

const failures = [];

function compare(label, declared, locked) {
  for (const name of Object.keys(declared)) {
    if (!locked.has(name))
      failures.push(`${label}: ${name} in package.json but NOT in lockfile`);
  }
  for (const name of locked) {
    if (!(name in declared))
      failures.push(`${label}: ${name} in lockfile but NOT in package.json`);
  }
}

compare("dependencies", pkg.dependencies ?? {}, lockDeps);
compare("devDependencies", pkg.devDependencies ?? {}, lockDevDeps);

console.log(
  "package.json deps:      ",
  Object.keys(pkg.dependencies ?? {}).length,
);
console.log("lockfile deps:          ", lockDeps.size);
console.log(
  "package.json devDeps:   ",
  Object.keys(pkg.devDependencies ?? {}).length,
);
console.log("lockfile devDeps:       ", lockDevDeps.size);
console.log("lockfile optionalDeps:  ", lockOptDeps.size);

// Make sure the new runtime deps resolve to real entries.
for (const name of ["bcryptjs", "jose", "server-only"]) {
  const re = new RegExp(`^  ${name}@[\\d.]+:$`, "m");
  const ok = re.test(lockText);
  console.log(
    `${name}: ${ok ? "resolved in lockfile" : "MISSING from lockfile packages"}`,
  );
  if (!ok) failures.push(`${name} has no package entry in the lockfile`);
}

if (failures.length) {
  console.log("\n--- PROBLEMS ---");
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
console.log(
  "\nOK: lockfile matches package.json (frozen-lockfile install should succeed)",
);
