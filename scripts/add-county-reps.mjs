/**
 * One-off: add County Representative (oversight-only) accounts to
 * data/users.json with bcrypt hashes, matching the existing account shape.
 *
 * Idempotent: accounts that already exist keep their hash and password.
 * Prints the plaintext passwords once so they can be handed to the reps.
 *
 *   node scripts/add-county-reps.mjs
 */
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";

const USERS = path.join(process.cwd(), "data", "users.json");
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** One rep per county that actually has staff in the roster. */
const COUNTIES = ["Embu", "Meru", "Nyandarua", "Tharaka Nithi", "Nairobi"];

function slug(county) {
  return county.toLowerCase().replace(/[^a-z0-9]+/g, ".");
}

function genPassword() {
  let out = "Chak!";
  for (let i = 0; i < 8; i++) {
    out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return out;
}

const users = JSON.parse(fs.readFileSync(USERS, "utf8"));
const created = [];
const kept = [];

for (const county of COUNTIES) {
  const email = `countyrep.${slug(county)}@chak.org`;

  if (users[email]) {
    kept.push(email);
    continue;
  }

  const password = genPassword();
  users[email] = {
    email,
    role: "county_rep",
    name: `County Representative — ${county}`,
    facility: "",
    county,
    jobTitle: "County Representative",
    phone: "",
    idNumber: "",
    passwordHash: bcrypt.hashSync(password, 10),
  };
  created.push({ email, password, county });
}

fs.writeFileSync(USERS, JSON.stringify(users, null, 2) + "\n", "utf8");

console.log(`accounts now: ${Object.keys(users).length}`);
if (kept.length) console.log(`already existed: ${kept.join(", ")}`);
if (created.length) {
  console.log("created:");
  for (const c of created)
    console.log(`  ${c.email}  /  ${c.password}  (${c.county})`);
}
