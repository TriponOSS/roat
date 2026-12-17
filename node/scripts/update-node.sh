#!/usr/bin/env bash
# roat-node auto-updater: pulls the latest published TriponOSS/roat
# release, extracts the bare relay binary from the Linux AppImage,
# smoke-tests it, swaps it in atomically, restarts the node, and rolls
# back if the restarted node fails its health check.
#
# Installed by scripts/install-node.sh and driven by the
# roat-node-update.timer systemd unit (daily). Run manually as root:
#   sudo roat-node-update.sh            # update if a newer binary exists
#   sudo roat-node-update.sh --check    # report latest vs installed, change nothing
#
# Rollout gate: GitHub "latest release" only sees PUBLISHED releases.
# Draft releases (tauri-action default) do not roll out until someone
# publishes them in the GitHub UI — that is the manual approval step.
#
# Env overrides: ROAT_UPDATE_REPO (default TriponOSS/roat), ROAT_BIN
# (/usr/local/bin/roat), ROAT_SERVICE (roat-node), ROAT_STATE_DIR
# (/usr/local/lib/roat-node), ROAT_SMOKE_PORT, ROAT_HEALTH_PORT,
# ROAT_SKIP_RESTART=1 (install only; containers/orchestrators restart
# themselves), ROAT_LOCAL_APPIMAGE=/path (offline/testing),
# ROAT_UPDATE_TAG (skip the API lookup; testing/mirrors).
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

# --- resolve latest published release + AppImage asset -------------------
TAG="${ROAT_UPDATE_TAG:-}"
ASSET_URL=""
if [ -n "${ROAT_LOCAL_APPIMAGE:-}" ]; then
  TAG="${TAG:-local}"
  cp "$ROAT_LOCAL_APPIMAGE" "$TMP/roat.AppImage"
else
  API="https://api.github.com/repos/${REPO}/releases/latest"
  JSON="$(curl -fsSL --retry 3 -H 'Accept: application/vnd.github+json' "$API")" \
    || die "GitHub API query failed for $REPO (network? repo gone private?)"
  if [ -z "$TAG" ]; then
    TAG="$(printf %s "$JSON" | grep -o '"tag_name": *"[^"]*"' | head -1 | sed 's/.*"tag_name": *"//; s/"$//' || true)"
  fi
  ASSET_URL="$(printf %s "$JSON" | grep -o '"browser_download_url": *"[^"]*amd64\.AppImage"' | head -1 | sed 's/.*: *"//; s/"$//' || true)"
  [ -n "$TAG" ] || die "no published release found for $REPO"
  [ -n "$ASSET_URL" ] || die "release $TAG has no amd64 AppImage asset; nodes only track x86_64 AppImage releases"
  log "latest published release: $TAG"
  curl -fsSL --retry 3 -o "$TMP/roat.AppImage" "$ASSET_URL" \
    || die "download failed: $ASSET_URL"
fi

# --- extract bare binary from the AppImage -------------------------------
# --appimage-extract needs no FUSE, so this works in bare containers too.
( cd "$TMP" && ./roat.AppImage --appimage-extract >/dev/null 2>&1 ) \
  || die "AppImage extraction failed"
CANDIDATE="$TMP/squashfs-root/usr/bin/roat-backend"
[ -x "$CANDIDATE" ] || die "no usr/bin/roat-backend inside the AppImage"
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
