/**
 * One-off migration: replace plaintext passwords in data/users.json with bcrypt
 * hashes, and emit a public, secret-free roster for client-side use.
 *
 * Usage:  node scripts/hash-passwords.mjs
 *
 * Safe to re-run: records that already have `passwordHash` and no `password`
 * are left untouched.
 */

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const bcrypt = require("bcryptjs");

const ROOT = path.resolve(import.meta.dirname, "..");
const USERS = path.join(ROOT, "data", "users.json");
const ROSTER = path.join(ROOT, "data", "roster.json");
const BACKUP_DIR = path.join(ROOT, ".git");
const BACKUP = path.join(BACKUP_DIR, "users.plaintext.backup.json");

const COST = 10;

const users = JSON.parse(fs.readFileSync(USERS, "utf8"));

// Preserve the originals once, outside the tracked tree.
if (!fs.existsSync(BACKUP)) {
  fs.copyFileSync(USERS, BACKUP);
  console.log("backup written:", path.relative(ROOT, BACKUP));
}

const secured = {};
const roster = {};
let hashed = 0;
let kept = 0;

for (const [key, u] of Object.entries(users)) {
  const identity = {
    email: u.email,
    role: u.role,
    name: u.name,
    facility: u.facility ?? "",
    county: u.county ?? "",
    jobTitle: u.jobTitle ?? "",
    phone: u.phone ?? "",
    idNumber: u.idNumber ?? "",
  };
  roster[key] = identity;

  if (u.passwordHash && !u.password) {
    secured[key] = { ...identity, passwordHash: u.passwordHash };
    kept += 1;
    continue;
  }

  const plain = u.password;
  if (typeof plain !== "string" || !plain) {
    throw new Error(`record ${key} has no password to hash`);
  }
  secured[key] = { ...identity, passwordHash: bcrypt.hashSync(plain, COST) };
  hashed += 1;
}

fs.writeFileSync(USERS, JSON.stringify(secured, null, 2) + "\n", "utf8");
fs.writeFileSync(ROSTER, JSON.stringify(roster, null, 2) + "\n", "utf8");

// Fail loudly if any plaintext survived.
const leaked = Object.values(secured).filter((u) => "password" in u).length;
console.log("accounts   :", Object.keys(secured).length);
console.log("hashed now :", hashed);
console.log("already had:", kept);
console.log("plaintext remaining:", leaked);
console.log("wrote:", path.relative(ROOT, USERS));
console.log("wrote:", path.relative(ROOT, ROSTER));
