#!/usr/bin/env bash
# roat-node auto-updater: installs the newest published relay release
# (`node-v*` tags of TriponOSS/roat, asset `roat-linux-x64`), smoke-tests
# it, swaps it in atomically, restarts the node, and rolls back if the
# restarted node fails its health check.
#
# Installed by node/scripts/install-node.sh and driven by the
# roat-node-update.timer systemd unit (daily). Run manually as root:
#   sudo roat-node-update.sh            # update if a newer binary exists
#   sudo roat-node-update.sh --check    # report latest vs installed, change nothing
#
# Rollout gate: drafts are invisible to the API, so a node only updates
# once someone publishes the node release draft that
# .github/workflows/node-release.yml created — that is the approval step.
#
# Env overrides: ROAT_UPDATE_REPO (default TriponOSS/roat),
# ROAT_UPDATE_TAG_PREFIX (default node-v), ROAT_UPDATE_ASSET (default
# roat-linux-x64), ROAT_BIN (/usr/local/bin/roat), ROAT_SERVICE
# (roat-node), ROAT_STATE_DIR (/usr/local/lib/roat-node), ROAT_SMOKE_PORT,
# ROAT_HEALTH_PORT, ROAT_SKIP_RESTART=1 (install only;
# containers/orchestrators restart themselves), ROAT_LOCAL_BINARY=/path
# (offline/testing), ROAT_UPDATE_TAG (skip the API lookup;
# testing/mirrors), ROAT_ALLOW_NONROOT=1 (dev runs).
#
# Needs curl and python3 for the release lookup (ROAT_UPDATE_TAG or
# ROAT_LOCAL_BINARY skip it).
set -euo pipefail

BIN="${ROAT_BIN:-/usr/local/bin/roat}"
SERVICE="${ROAT_SERVICE:-roat-node}"
STATE_DIR="${ROAT_STATE_DIR:-/usr/local/lib/roat-node}"
REPO="${ROAT_UPDATE_REPO:-TriponOSS/roat}"
CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1

log() { printf '[roat-update] %s\n' "$*"; }
die() { printf '[roat-update] ERROR: %s\n' "$*" >&2; exit 1; }

if [ "$CHECK_ONLY" -eq 0 ] && [ "${ROAT_ALLOW_NONROOT:-0}" != "1" ] && [ "$(id -u)" -ne 0 ]; then
  die "must run as root (writes $BIN and restarts $SERVICE); try sudo"
fi

mkdir -p "$STATE_DIR" 2>/dev/null || true
# Serialize runs (systemd timer vs manual invocation).
if command -v flock >/dev/null 2>&1; then
  exec 9>"$STATE_DIR/update.lock"
  flock -n 9 || { log "another update is already running"; exit 0; }
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

# --- resolve the newest published node release ---------------------------
TAG="${ROAT_UPDATE_TAG:-}"
PREFIX="${ROAT_UPDATE_TAG_PREFIX:-node-v}"
ASSET="${ROAT_UPDATE_ASSET:-roat-linux-x64}"
if [ -n "${ROAT_LOCAL_BINARY:-}" ]; then
  TAG="${TAG:-local}"
  cp "$ROAT_LOCAL_BINARY" "$TMP/roat"
else
  command -v python3 >/dev/null 2>&1 \
    || die "python3 is required to parse the GitHub releases API; install it or pass ROAT_UPDATE_TAG=<tag>"
  API="https://api.github.com/repos/${REPO}/releases?per_page=30"
  JSON="$(curl -fsSL --retry 3 -H 'Accept: application/vnd.github+json' "$API")" \
    || die "GitHub API query failed for $REPO (network? repo gone private?)"
  if [ -z "$TAG" ]; then
    # Newest published release whose tag starts with $PREFIX and is neither a
    # draft nor a prerelease. The list endpoint returns releases newest first,
    # so the first match is the newest; drafts never appear in it at all.
    TAG="$(printf %s "$JSON" | python3 -c '
import json, sys
prefix = sys.argv[1]
for rel in json.load(sys.stdin):
    if rel.get("draft") or rel.get("prerelease"):
        continue
    if rel["tag_name"].startswith(prefix):
        print(rel["tag_name"])
        break
' "$PREFIX")"
  fi
  [ -n "$TAG" ] || die "no published ${PREFIX}* release found for $REPO"
  ASSET_URL="https://github.com/${REPO}/releases/download/${TAG}/${ASSET}"
  log "release: $TAG (asset $ASSET)"
  curl -fsSL --retry 3 -o "$TMP/roat" "$ASSET_URL" || die "download failed: $ASSET_URL"
fi

CANDIDATE="$TMP/roat"
[ -s "$CANDIDATE" ] || die "no binary at $CANDIDATE"
chmod +x "$CANDIDATE"

sha_of() { sha256sum "$1" | cut -d' ' -f1; }
CAND_SHA="$(sha_of "$CANDIDATE")"
CUR_SHA=""
[ -f "$BIN" ] && CUR_SHA="$(sha_of "$BIN")"

log "installed: ${CUR_SHA:-none}  candidate($TAG): $CAND_SHA"
if [ "$CHECK_ONLY" -eq 1 ]; then
  if [ "$CUR_SHA" = "$CAND_SHA" ]; then
    log "check: up to date"
  else
    log "check: update available ($TAG)"
  fi
  exit 0
fi
if [ "$CUR_SHA" = "$CAND_SHA" ]; then
  log "already up to date ($TAG); nothing to do"
  printf '%s\n' "$TAG" > "$STATE_DIR/version"
  printf '%s\n' "$CAND_SHA" > "$STATE_DIR/sha256"
  exit 0
fi

# --- smoke-test the candidate before touching the installed binary -------
probe() { # probe <port>: 0 if something accepts TCP there
  timeout 2 bash -c "</dev/tcp/127.0.0.1/$1" 2>/dev/null
}
smoke_ok=0
smoke_port="${ROAT_SMOKE_PORT:-14001}"
mkdir -p "$TMP/smoke-data"
for try in 0 1 2 3 4; do
  port=$((smoke_port + try))
  ROAT_BIND="127.0.0.1:$port" ROAT_NODE_DIR="$TMP/smoke-data" \
    "$CANDIDATE" --node >"$TMP/smoke.log" 2>&1 &
  spid=$!
  for _ in $(seq 1 20); do
    if probe "$port"; then smoke_ok=1; break; fi
    kill -0 "$spid" 2>/dev/null || break
    sleep 0.25
  done
  kill "$spid" 2>/dev/null || true
  wait "$spid" 2>/dev/null || true
  [ "$smoke_ok" -eq 1 ] && break
done
if [ "$smoke_ok" -ne 1 ]; then
  tail -20 "$TMP/smoke.log" >&2 || true
  die "smoke test failed; installed binary untouched"
fi
log "smoke test passed (candidate accepted TCP on 127.0.0.1:$port)"

# --- backup, atomic swap, stamp ------------------------------------------
PREV_TAG="$(cat "$STATE_DIR/version" 2>/dev/null || echo manual)"
BACKUP=""
if [ -f "$BIN" ]; then
  BACKUP="$BIN.bak.${PREV_TAG}"
  cp -a "$BIN" "$BACKUP"
  log "backup: $BACKUP"
fi
install -m 0755 "$CANDIDATE" "$BIN.new.$$"
mv -f "$BIN.new.$$" "$BIN"
printf '%s\n' "$TAG" > "$STATE_DIR/version"
printf '%s\n' "$CAND_SHA" > "$STATE_DIR/sha256"
log "installed $TAG"

# --- restart + health check (rollback on failure) ------------------------
restart_node() {
  if [ "${ROAT_SKIP_RESTART:-0}" = "1" ]; then
    log "ROAT_SKIP_RESTART=1: restart left to the supervisor"
    return 0
  fi
  if command -v systemctl >/dev/null 2>&1 && systemctl cat "$SERVICE" >/dev/null 2>&1; then
    systemctl restart "$SERVICE"
  elif pgrep -x roat >/dev/null 2>&1; then
    pkill -x roat || true # watchdog (run-node.sh) relaunches the new binary
  elif [ -x /usr/local/bin/roat-node-watchdog.sh ]; then
    setsid nohup env ROAT_BIND="${ROAT_BIND:-0.0.0.0:4001}" \
      ROAT_NODE_DIR="${ROAT_NODE_DIR:-/var/lib/roat-node}" \
      /usr/local/bin/roat-node-watchdog.sh >>/var/log/roat-node.log 2>&1 < /dev/null &
  else
    log "WARNING: no systemd unit or watchdog found; restart the node manually"
  fi
}
health_port() {
  if [ -n "${ROAT_HEALTH_PORT:-}" ]; then
    printf '%s' "$ROAT_HEALTH_PORT"; return
  fi
  local unit="/etc/systemd/system/$SERVICE.service" bind=""
  [ -f "$unit" ] && bind="$(grep -o 'ROAT_BIND=[^ ]*' "$unit" | head -1 | cut -d= -f2)"
  bind="${bind:-${ROAT_BIND:-0.0.0.0:4001}}"
  printf '%s' "${bind##*:}"
}

restart_node
if [ "${ROAT_SKIP_RESTART:-0}" != "1" ]; then
  HPORT="$(health_port)"
  healthy=0
  for _ in $(seq 1 24); do
    if probe "$HPORT"; then healthy=1; break; fi
    sleep 0.5
  done
  if [ "$healthy" -ne 1 ]; then
    log "health check failed on port $HPORT after installing $TAG"
    if [ -n "$BACKUP" ] && [ -f "$BACKUP" ]; then
      log "rolling back to $BACKUP"
      install -m 0755 "$BACKUP" "$BIN.new.$$"
      mv -f "$BIN.new.$$" "$BIN"
      printf '%s\n' "$PREV_TAG" > "$STATE_DIR/version"
      restart_node
    fi
    die "update to $TAG failed health check; rolled back"
  fi
  log "node healthy on port $HPORT after update to $TAG"
fi
log "done: now at $TAG"
