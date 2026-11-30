#!/usr/bin/env bash
# ============================================================================
#  CHAK Timesheet Portal — server-side deploy script
#
#  Run by .github/workflows/deploy.yml, PIPED over SSH into `bash -s`:
#
#      ssh test@<box> "REPO_DIR=/opt/timesheets SERVICE_NAME=timesheets bash -s" \
#          < deploy/deploy.sh
#
#  It is deliberately NOT executed out of the clone, because it runs
#  `git reset --hard` itself — bash would otherwise re-read a file that just
#  changed underneath it.
#
#  It is also safe to run by hand once the tree is on the box:
#
#      bash /opt/timesheets/deploy/deploy.sh
#
#  What it does:
#     1. fetch origin and hard-reset the clone to origin/<branch>
#     2. pnpm install, but ONLY when node_modules is absent or the lockfile,
#        package.json changed in this deploy
#     3. pnpm build  — required every time: `next start` serves .next/
#     4. restart the systemd unit and poll it
#     5. if it never comes up, reset to the previous commit, rebuild and
#        restart, so a bad push cannot leave the site down
#
#  Overridable environment:
#      REPO_DIR       /opt/timesheets
#      SERVICE_NAME   timesheets
#      BRANCH         main
#      APP_URL        http://127.0.0.1:5300
#      HEALTH_TIMEOUT 240   seconds to wait for "/" to answer after restart
# ============================================================================
set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/timesheets}"
SERVICE_NAME="${SERVICE_NAME:-timesheets}"
BRANCH="${BRANCH:-main}"
APP_URL="${APP_URL:-http://127.0.0.1:5300}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-240}"

log()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\n\033[1;33m!! %s\033[0m\n' "$*"; }

# ── preflight ───────────────────────────────────────────────────────────────
[ -d "$REPO_DIR/.git" ] || { warn "No git clone at $REPO_DIR"; exit 1; }
cd "$REPO_DIR"

command -v node >/dev/null 2>&1 || { warn "node is not on PATH"; exit 1; }
command -v pnpm >/dev/null 2>&1 || { warn "pnpm is not on PATH"; exit 1; }

[ -f .env.local ] || warn ".env.local is MISSING — AUTH_SECRET falls back to the public default, so sessions can be forged"

# ── 1. bring the clone up to date ───────────────────────────────────────────
log "Fetching origin/$BRANCH"
git fetch --prune origin

PREV="$(git rev-parse HEAD)"
NEXT="$(git rev-parse "origin/$BRANCH")"

if [ "$PREV" = "$NEXT" ]; then
  log "Already at $(git rev-parse --short HEAD) — redeploying anyway"
else
  log "Moving $(git rev-parse --short "$PREV") -> $(git rev-parse --short "$NEXT")"
fi

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  warn "Tracked files are dirty — the hard reset below will discard those edits"
fi

# Hard reset, not pull: on a deploy target the remote is the truth, and a dirty
# tree or a merge conflict on the server can never block a release.
# Untracked files are left alone, which is what preserves .env.local,
# node_modules/ and .next/ — all three are gitignored.
git reset --hard "$NEXT"

# ── 2. dependencies ─────────────────────────────────────────────────────────
if [ ! -d node_modules ]; then
  log "node_modules absent — installing dependencies"
  pnpm install --frozen-lockfile
elif ! git diff --quiet "$PREV" "$NEXT" -- pnpm-lock.yaml package.json; then
  log "pnpm-lock.yaml / package.json changed — installing dependencies"
  pnpm install --frozen-lockfile
else
  log "Dependencies unchanged — skipping install"
fi

# ── 3. build ────────────────────────────────────────────────────────────────
# Not optional: `next start` serves the compiled .next/ directory, so a restart
# without a build ships nothing at all.
log "Building"
pnpm build

# ── 4. restart and wait for it ──────────────────────────────────────────────
restart_and_check() {
  log "Restarting $SERVICE_NAME"
  if ! sudo -n systemctl restart "$SERVICE_NAME"; then
    warn "sudo -n systemctl restart $SERVICE_NAME failed — check /etc/sudoers.d/timesheets-deploy"
    return 1
  fi

  log "Waiting for $APP_URL/ (up to ${HEALTH_TIMEOUT}s)"
  local waited=0 code="000"
  while [ "$waited" -lt "$HEALTH_TIMEOUT" ]; do
    # No `|| echo 000` here: curl -w already prints 000 on failure, and adding
    # the fallback produces "000000".
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$APP_URL/" 2>/dev/null || true)"
    [ -n "$code" ] || code="000"
    if [ "$code" = "200" ]; then
      log "GET / -> 200 after ${waited}s"
      break
    fi
    sleep 3
    waited=$((waited + 3))
  done

  if [ "$code" != "200" ]; then
    warn "GET / never returned 200 (last: $code)"
    return 1
  fi

  # Durability probe. 503 means the store is unusable — the failure mode that
  # would come up healthy and silently drop submissions, so it fails the deploy.
  # 401/403 would mean the route is auth-gated, which is not a deploy failure.
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$APP_URL/api/health" 2>/dev/null || true)"
  [ -n "$code" ] || code="000"
  case "$code" in
    200)     log "/api/health -> 200 (store is durable)" ;;
    503)     warn "/api/health -> 503 — the data store is unusable"; return 1 ;;
    401|403) warn "/api/health -> $code (auth-gated) — durability not verified" ;;
    *)       warn "/api/health -> $code — not treated as a deploy failure" ;;
  esac

  return 0
}

if restart_and_check; then
  log "SUCCESS — $(git rev-parse --short HEAD) is live at $APP_URL"
  exit 0
fi

# ── 5. rollback ─────────────────────────────────────────────────────────────
warn "HEALTH CHECK FAILED on $(git rev-parse --short HEAD)"

if [ "$PREV" = "$NEXT" ]; then
  warn "Nothing to roll back to — the failing commit was already live."
  warn "Inspect:  journalctl -u $SERVICE_NAME -n 200 --no-pager"
  exit 1
fi

warn "Rolling back to $(git rev-parse --short "$PREV")"
git reset --hard "$PREV"
pnpm install --frozen-lockfile || true

if pnpm build && restart_and_check; then
  warn "Rolled back — the site is UP on the previous code."
  warn "The push was NOT deployed. Fix forward, then push again."
else
  warn "Rollback ALSO failed to come up. The site is down."
  warn "Inspect:  journalctl -u $SERVICE_NAME -n 200 --no-pager"
fi

exit 1
