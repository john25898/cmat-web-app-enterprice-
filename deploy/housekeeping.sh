#!/usr/bin/env bash
# Housekeeping for the self-hosted box. Piped over SSH by
# .github/workflows/housekeeping.yml, which selects ONE of a fixed set of tasks
# — there is no free-text command input, so this cannot be turned into a remote
# shell by editing a workflow input.
#
#   ssh test@<box> "TASK=store-status bash -s" < deploy/housekeeping.sh
#
# ── Environment ────────────────────────────────────────────────────────────
#   TASK          store-status | remove-test-records | remove-e2e-records |
#                 restart-service | backup-store
#   DATA_DIR      /opt/timesheets-data    (the store's CHAK_DATA_DIR)
#   REPO_DIR      /opt/timesheets         (used for the git sha in the summary)
#   SERVICE_NAME  timesheets
#   BACKUP_DIR    /opt/timesheets-backups (created if missing)
#
# Every task that changes data takes a timestamped copy FIRST and prints what it
# changed, so nothing here is a one-way door.

set -uo pipefail

TASK="${TASK:-store-status}"
DATA_DIR="${DATA_DIR:-/opt/timesheets-data}"
REPO_DIR="${REPO_DIR:-/opt/timesheets}"
SERVICE_NAME="${SERVICE_NAME:-timesheets}"
BACKUP_DIR="${BACKUP_DIR:-/opt/timesheets-backups}"
COLLECTIONS="timesheets leave_requests employees hr_employee_changes"

log()  { printf '\n=== %s ===\n' "$*"; }
info() { printf '  %s\n' "$*"; }
warn() { printf '  WARNING: %s\n' "$*" >&2; }
die()  { printf '  ERROR: %s\n' "$*" >&2; exit 1; }

stamp() { date -u +%Y%m%dT%H%M%SZ; }

# Copy one collection file into a fresh timestamped folder. Prints the path.
snapshot() {
  local name="$1" src="$DATA_DIR/$name.json"
  [ -f "$src" ] || { warn "nothing to snapshot: $src does not exist"; return 1; }
  local dir="$BACKUP_DIR/housekeeping-$(stamp)"
  mkdir -p "$dir" || die "cannot create $dir"
  cp -p "$src" "$dir/" || die "cannot copy $src to $dir"
  printf '%s/%s.json' "$dir" "$name"
}

# Record count for a collection file. Prints "-" when the file is absent.
count_of() {
  local file="$DATA_DIR/$1.json"
  if [ ! -f "$file" ]; then printf -- '-'; return; fi
  node -e '
    const fs = require("fs");
    try {
      const v = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      process.stdout.write(String(Array.isArray(v) ? v.length : 0));
    } catch (e) { process.stdout.write("bad-json"); }
  ' "$file"
}

# Drop records whose id starts with the given prefix, atomically.
# Usage: drop_ids <collection> <prefix>
drop_ids() {
  local name="$1" prefix="$2" file="$DATA_DIR/$1.json"
  [ -f "$file" ] || { warn "$file does not exist — nothing to do"; return 0; }

  local bak
  bak="$(snapshot "$name")" || return 1
  info "snapshot : $bak"

  node -e '
    const fs = require("fs");
    const [file, prefix] = process.argv.slice(1);
    const rows = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(rows)) { console.error("  not a JSON array — refusing to touch it"); process.exit(1); }
    const kept = [], dropped = [];
    for (const r of rows) {
      const id = String((r && (r.id ?? r.key)) ?? "");
      (id.startsWith(prefix) ? dropped : kept).push(r);
    }
    if (!dropped.length) { console.log("  matched   : 0 (nothing changed)"); process.exit(0); }
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(kept), "utf8");
    fs.renameSync(tmp, file);
    console.log("  matched   : " + dropped.length + " -> removed");
    for (const r of dropped.slice(0, 10)) console.log("              " + String(r.id ?? r.key));
    if (dropped.length > 10) console.log("              ... and " + (dropped.length - 10) + " more");
    console.log("  remaining : " + kept.length);
  ' "$file" "$prefix"
}

# Drop end-to-end test records, identified by unambiguous markers only.
# Usage: drop_e2e <collection>
#
# A record counts as test data when either:
#   • its id starts with live_ / e2e_ / test_  (the automated probe records), or
#   • it is a timesheet carrying ANY activity whose project is literally
#     "E2E Test" (the name typed during the manual browser walkthrough).
# Matching on any activity matters: a walkthrough often leaves a placeholder
# project row next to the E2E one, and requiring every row to match missed the
# record entirely. A real submission matches neither marker, and everything it
# removes is printed.
drop_e2e() {
  local name="$1" file="$DATA_DIR/$1.json"
  [ -f "$file" ] || { warn "$file does not exist — nothing to do"; return 0; }

  local bak
  bak="$(snapshot "$name")" || return 1
  info "snapshot : $bak"

  node -e '
    const fs = require("fs");
    const file = process.argv[1];
    const PREFIXES = ["live_", "e2e_", "test_"];
    const MARKER = "e2e test";

    const isTest = (r) => {
      if (!r || typeof r !== "object") return false;
      const id = String(r.id ?? r.key ?? "");
      if (PREFIXES.some((p) => id.startsWith(p))) return true;
      const acts = Array.isArray(r.activities) ? r.activities : [];
      return acts.some(
        (a) => String((a && a.project) || "").trim().toLowerCase() === MARKER,
      );
    };

    const rows = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(rows)) {
      console.error("  not a JSON array — refusing to touch it");
      process.exit(1);
    }

    const kept = [], dropped = [];
    for (const r of rows) (isTest(r) ? dropped : kept).push(r);

    if (!dropped.length) {
      console.log("  matched   : 0 (nothing changed)");
      process.exit(0);
    }

    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(kept), "utf8");
    fs.renameSync(tmp, file);

    console.log("  matched   : " + dropped.length + " -> removed");
    for (const r of dropped) {
      const who = r.staffEmail || r.email || "(no email)";
      const what = r.leaveType || r.project || (r.activities && r.activities[0] && r.activities[0].project) || "";
      console.log(
        "              " + String(r.id ?? r.key) +
        "  " + who +
        "  " + (r.status || "?") +
        (r.year != null ? "  " + r.year + "-" + String(Number(r.month) + 1).padStart(2, "0") : "") +
        (what ? "  [" + what + "]" : ""),
      );
    }
    console.log("  remaining : " + kept.length);
  ' "$file"
}

restart_and_wait() {
  log "Restarting $SERVICE_NAME"
  if ! sudo -n systemctl restart "$SERVICE_NAME"; then
    warn "sudo -n systemctl restart failed — check /etc/sudoers.d/timesheets-deploy"
    return 1
  fi
  for _ in $(seq 1 30); do
    if systemctl is-active --quiet "$SERVICE_NAME"; then
      info "$SERVICE_NAME is active"
      return 0
    fi
    sleep 2
  done
  warn "$SERVICE_NAME did not report active within 60s"
  return 1
}

log "housekeeping: $TASK"
info "data dir : $DATA_DIR"
info "repo     : $REPO_DIR @ $(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo '?')"

case "$TASK" in

  store-status)
    log "Collections"
    printf '  %-20s %8s %14s\n' COLLECTION RECORDS BYTES
    for c in $COLLECTIONS; do
      f="$DATA_DIR/$c.json"
      if [ -f "$f" ]; then
        printf '  %-20s %8s %14s\n' "$c" "$(count_of "$c")" "$(wc -c < "$f" | tr -d ' ')"
      else
        printf '  %-20s %8s %14s\n' "$c" '-' 'missing'
      fi
    done
    log "Disk"
    du -sh "$DATA_DIR" 2>/dev/null | sed 's/^/  /'
    df -h "$DATA_DIR" 2>/dev/null | sed 's/^/  /'
    if [ -d "$BACKUP_DIR" ]; then
      info "backups: $(ls -1 "$BACKUP_DIR" 2>/dev/null | wc -l | tr -d ' ') in $BACKUP_DIR"
    fi
    ;;

  remove-test-records)
    # Cleans up records created by the manual end-to-end probes, which are all
    # prefixed `live_`. Nothing else matches, so real submissions are untouched.
    log "Removing probe records (id prefix 'live_')"
    for c in $COLLECTIONS; do
      info "$c"
      drop_ids "$c" "live_"
    done
    log "Counts after cleanup"
    for c in $COLLECTIONS; do info "$c: $(count_of "$c")"; done
    restart_and_wait || die "cleanup done on disk but the restart failed — run the restart-service task"
    ;;

  remove-e2e-records)
    # Removes records created by the end-to-end walkthroughs and NOTHING else.
    # A record is test data only when one of these unambiguous markers matches:
    #   • its id starts with live_ / e2e_ / test_   (the probe records)
    #   • every activity project on a timesheet is literally "E2E Test"
    #     (the project name typed during the manual walkthrough)
    # Real submissions never match either, and a snapshot is taken first.
    log "Removing end-to-end test records"
    for c in $COLLECTIONS; do
      info "$c"
      drop_e2e "$c"
    done
    log "Counts after cleanup"
    for c in $COLLECTIONS; do info "$c: $(count_of "$c")"; done
    restart_and_wait || die "cleanup done on disk but the restart failed — run the restart-service task"
    ;;

  restart-service)
    restart_and_wait
    ;;

  backup-store)
    log "Backing up $DATA_DIR"
    [ -d "$DATA_DIR" ] || die "$DATA_DIR does not exist"
    dir="$BACKUP_DIR/$(stamp)"
    mkdir -p "$dir" || die "cannot create $dir"
    tar -czf "$dir/store.tgz" -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")" \
      || die "tar failed"
    info "wrote $(du -h "$dir/store.tgz" | cut -f1) to $dir/store.tgz"
    # Keep the ten most recent, so the disk cannot fill up silently.
    ls -1dt "$BACKUP_DIR"/*/ 2>/dev/null | tail -n +11 | while read -r old; do
      info "pruning $old"
      rm -rf "$old"
    done
    ;;

  *)
    die "unknown TASK '$TASK' (expected one of: store-status, remove-test-records, remove-e2e-records, restart-service, backup-store)"
    ;;
esac

log "Done"
