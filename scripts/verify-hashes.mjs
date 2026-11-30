import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const bcrypt = require("bcryptjs");

const ROOT = path.resolve(import.meta.dirname, "..");
const plain = JSON.parse(
  fs.readFileSync(
    path.join(ROOT, ".git", "users.plaintext.backup.json"),
    "utf8",
  ),
);
const secured = JSON.parse(
  fs.readFileSync(path.join(ROOT, "data", "users.json"), "utf8"),
);
const roster = JSON.parse(
  fs.readFileSync(path.join(ROOT, "data", "roster.json"), "utf8"),
);

let ok = 0;
let bad = 0;
const failures = [];

for (const [key, p] of Object.entries(plain)) {
  const s = secured[key];
  if (!s) {
    failures.push(`${key}: missing`);
    bad++;
    continue;
  }
  if (bcrypt.compareSync(p.password, s.passwordHash)) ok++;
  else {
    failures.push(`${key}: hash mismatch`);
    bad++;
  }
  // confirm a wrong password fails
  if (bcrypt.compareSync(p.password + "x", s.passwordHash)) {
    failures.push(`${key}: wrong pw accepted`);
    bad++;
  }
  // identity preserved
  for (const f of [
    "email",
    "role",
    "name",
    "facility",
    "county",
    "jobTitle",
    "phone",
    "idNumber",
  ]) {
    if ((p[f] ?? "") !== (s[f] ?? "")) {
      failures.push(`${key}: ${f} drifted`);
      bad++;
    }
    if ((p[f] ?? "") !== (roster[key][f] ?? "")) {
      failures.push(`${key}: roster ${f} drifted`);
      bad++;
    }
  }
}

const sample = Object.keys(plain).find((k) => plain[k].role === "program_hr");
console.log(
  "sample:",
  sample,
  "hash prefix:",
  secured[sample].passwordHash.slice(0, 7),
);
console.log("verified OK:", ok, "problems:", bad);
if (failures.length) console.log(failures.slice(0, 10));
console.log(
  "roster record has password field:",
  "password" in roster[sample] || "passwordHash" in roster[sample],
);
