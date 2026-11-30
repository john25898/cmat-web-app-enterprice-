import fs from "node:fs";
import crypto from "node:crypto";

const secret = crypto.randomBytes(48).toString("base64url");
const envPath = ".env.local";

let existing = "";
if (fs.existsSync(envPath)) {
  existing = fs.readFileSync(envPath, "utf8");
  if (/^AUTH_SECRET=/m.test(existing)) {
    console.log(
      "AUTH_SECRET already present in .env.local - leaving untouched.",
    );
    process.exit(0);
  }
}

const addition =
  (existing.length && !existing.endsWith("\n") ? "\n" : "") +
  `# Signing key for the chak_session JWT cookie. Generate with:\n` +
  `#   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"\n` +
  `AUTH_SECRET=${secret}\n`;

fs.writeFileSync(envPath, existing + addition, "utf8");
console.log("Wrote AUTH_SECRET to .env.local");
