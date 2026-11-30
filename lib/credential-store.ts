/**
 * Runtime password overrides.
 *
 * `data/users.json` is committed to git and bundled at build time, so it is the
 * immutable baseline: it cannot be written to at runtime (the import is a build
 * artefact) and it must not be, because every deploy runs `git reset --hard` on
 * the clone and would silently revert a password change.
 *
 * A changed password is therefore stored here instead, in a small JSON file
 * next to the records — `CHAK_DATA_DIR/credentials.json` on the box, i.e.
 * /opt/timesheets-data, which is outside the clone.
 *
 *   { "someone@chak.org": { "passwordHash": "$2a$…", "updatedAt": "…" } }
 *
 * Login checks this file first and falls back to the bundled hash. Deleting an
 * entry restores the original password, which makes a forgotten-password
 * recovery possible from the shell without a rebuild.
 */

import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";

import { storeDir } from "./server-store";

export interface PasswordOverride {
  passwordHash: string;
  updatedAt: string;
}

type OverrideMap = Record<string, PasswordOverride>;

/** Shortest password the change-password endpoint will accept. */
export const MIN_PASSWORD_LENGTH = 8;

/** Guards against a pathological body being hashed. */
export const MAX_PASSWORD_LENGTH = 200;

function credentialFile(): string {
  return path.join(storeDir(), "credentials.json");
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Every override on disk. A missing, empty or corrupt file is treated as "no
 * overrides", so a damaged file degrades to the committed passwords rather
 * than locking everybody out.
 */
export async function readPasswordOverrides(): Promise<OverrideMap> {
  try {
    const raw = await fs.readFile(credentialFile(), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: OverrideMap = {};
    for (const [key, value] of Object.entries(parsed as OverrideMap)) {
      const entry = value as Partial<PasswordOverride> | null;
      if (
        entry &&
        typeof entry.passwordHash === "string" &&
        entry.passwordHash.length > 0
      ) {
        out[normaliseEmail(key)] = {
          passwordHash: entry.passwordHash,
          updatedAt:
            typeof entry.updatedAt === "string" ? entry.updatedAt : "",
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** The override for one account, or null when the committed hash still applies. */
export async function readPasswordOverride(
  email: string,
): Promise<PasswordOverride | null> {
  const overrides = await readPasswordOverrides();
  return overrides[normaliseEmail(email)] ?? null;
}

// Serialise writes so two simultaneous changes cannot clobber each other.
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Store a new hash for an account. Written atomically (temp file, then rename)
 * so a crash mid-write cannot leave a half-file that locks the user out.
 */
export async function writePasswordOverride(
  email: string,
  passwordHash: string,
): Promise<void> {
  const key = normaliseEmail(email);

  return enqueue(async () => {
    const overrides = await readPasswordOverrides();
    overrides[key] = {
      passwordHash,
      updatedAt: new Date().toISOString(),
    };

    const dir = storeDir();
    await fs.mkdir(dir, { recursive: true });
    const target = path.join(dir, "credentials.json");
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(overrides, null, 2), "utf8");
    await fs.rename(tmp, target);
  });
}

/** True when the account is using a password changed after deployment. */
export async function hasPasswordOverride(email: string): Promise<boolean> {
  return Boolean(await readPasswordOverride(email));
}

/** Number of accounts whose password has been changed. */
export async function changedPasswordCount(): Promise<number> {
  return Object.keys(await readPasswordOverrides()).length;
}
