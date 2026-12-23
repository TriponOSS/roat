#!/usr/bin/env bash
# The `roat` command: one entry point for every mode.
#
#   roat            desktop app (default)
#   roat app        same
#   roat web        serve the app to a browser
#   roat node       relay node
#   roat hub        hub directory
#   roat update     update the installed AppImage
#   roat --node     legacy aliases, still accepted
#
# Two reasons this wrapper exists.
#
# 1. The desktop build ships as a type-2 AppImage, which mounts itself through
#    FUSE before it runs. On hosts where the kernel refuses that mount
#    ("fusermount: mount failed: Operation not permitted") the app can never
#    start, although extraction works, so the mount is probed once, the answer
#    cached per AppImage file, and the runtime's APPIMAGE_EXTRACT_AND_RUN=1 path
#    is used when the mount is unavailable.
# 2. Builds older than the unified CLI ignore an unknown subcommand and open the
#    desktop app instead, and read their configuration from env vars only. This
#    launcher detects such a build once and gives it the same interface:
#    subcommands and flags become `--node`/`--hub` plus ROAT_* env vars, and
#    `roat --help` never opens a window.
#
# Environments:
#   ROAT_APPIMAGE=<path>          start this AppImage instead of the search path
#   ROAT_LAUNCH_MODE=fuse|extract force a start path, skip the probe
#   ROAT_FORCE_PROBE=1            re-probe even when the cache exists
set -u

APP=""
for c in "${ROAT_APPIMAGE:-}" "${XDG_DATA_HOME:-$HOME/.local/share}/roat/roat.AppImage" \
         "$HOME/Applications/roat.AppImage" "$HOME/.local/bin/roat.AppImage"; do
  if [ -n "$c" ] && [ -x "$c" ]; then APP="$c"; break; fi
done
if [ -z "$APP" ]; then
  echo "roat: no roat AppImage found (looked in ~/.local/share/roat, ~/Applications, ~/.local/bin)." >&2
  echo "      Install one, or point at it: ROAT_APPIMAGE=/path/to/roat.AppImage roat" >&2
  exit 1
fi

cache="${XDG_CACHE_HOME:-$HOME/.cache}/roat"
mkdir -p "$cache" 2>/dev/null || true
state="$cache/launch"
# The cache belongs to one AppImage file: replacing it (update) invalidates the
# answers, so a new build re-probes instead of inheriting the old build's.
stamp="$(stat -c '%Y-%s' "$APP" 2>/dev/null || echo 0-0)"

# Can the runtime mount here? `--appimage-mount` is the runtime's own mount test:
# it mounts, prints the mountpoint and waits, so being alive after a moment means
# the mount worked.
probe_mount() {
  local tmp mp rc
  tmp="$(mktemp -d)" || { echo fuse; return; }
  timeout 3 "$APP" --appimage-mount >"$tmp/out" 2>"$tmp/err"
  rc=$?
  mp="$(head -n 1 "$tmp/out" 2>/dev/null || true)"
  [ -n "$mp" ] && fusermount3 -u "$mp" 2>/dev/null
  rm -rf "$tmp"
  # 124 = the runtime was still mounted and waiting when the timer fired.
  if [ "$rc" = "124" ]; then echo fuse; else echo extract; fi
}

# Which CLI is inside? `--version` answers it: a unified build prints "roat <x.y.z>"
# and exits before touching any toolkit; an older GUI build has no such flag, so it
# is asked with the toolkit backends blanked out and dies instead of flashing a
# window.
#
# The probe must start the AppImage the same way the run will. Where the mount is
# unavailable the answer therefore comes from the extraction path too; asking the
# runtime without it can never succeed there, and every build - unified included -
# would be misread as legacy.
#
# The first extraction of a full-size AppImage costs tens of seconds, so the leash
# is long. A run that still does not answer is reported as "unknown" and is not
# cached, so the next run asks again rather than freezing a wrong answer.
probe_cli() {
  local out rc
  if [ "$START" = "extract" ]; then
    # `env` stops reading its own options at the first assignment, so every -u
    # comes first and only then the assignments; otherwise env tries to run "-u".
    out="$(timeout "${ROAT_PROBE_TIMEOUT:-90}" env -u DISPLAY -u WAYLAND_DISPLAY \
      GDK_BACKEND=invalid APPIMAGE_EXTRACT_AND_RUN=1 "$APP" --version 2>/dev/null)"; rc=$?
  else
    out="$(timeout "${ROAT_PROBE_TIMEOUT:-90}" env -u DISPLAY -u WAYLAND_DISPLAY \
      GDK_BACKEND=invalid "$APP" --version 2>/dev/null)"; rc=$?
  fi
  case "$out" in
    "roat "[0-9]*.[0-9]*) echo unified ;;
    *) if [ "$rc" = "124" ]; then echo unknown; else echo legacy; fi ;;
  esac
}

legacy_help() {
  cat <<'TXT'
Usage: roat [app|web|node|hub|update] [flags]

  roat           desktop app (default)
  roat app       same
  roat web       serve the app to a browser (not in this build)
  roat update    update the app (not in this build)
  roat node      relay node
  roat hub       hub directory
  roat --node    legacy aliases, still accepted

Flags: --bind <host:port>, --data-dir <path>, --hubs <csv>, -h/--help

The installed build predates the unified CLI: it knows only --node / --hub and
reads ROAT_BIND, ROAT_NODE_DIR, ROAT_HUB_DIR and ROAT_HUBS from the environment.
Update the app to get `roat web`, `roat update` and real flags.
TXT
}

START=""
CLI=""
if [ -n "${ROAT_LAUNCH_MODE:-}" ]; then
  START="$ROAT_LAUNCH_MODE"
elif [ "${ROAT_FORCE_PROBE:-0}" != "1" ] && [ -r "$state" ]; then
  read -r cached_stamp START CLI <"$state" 2>/dev/null || START=""
  [ "$cached_stamp" = "$stamp" ] || START=""
fi
if [ -z "$START" ] || [ -z "$CLI" ]; then
  START="${START:-$(probe_mount)}"
  CLI="$(probe_cli)"
  if [ "$CLI" = "unknown" ]; then
    # The probe could not answer. Keep the mount answer, leave the CLI field empty
    # so the next run asks again, and dispatch as unified - what every build that
    # has a subcommand parser is. A build without one ignores the word anyway.
    printf '%s %s\n' "$stamp" "$START" >"$state" 2>/dev/null || true
    CLI="unified"
  else
    printf '%s %s %s\n' "$stamp" "$START" "$CLI" >"$state" 2>/dev/null || true
  fi
fi

# Only an explicit mode word is pulled out of argv here. The unified build then
# gets the rest untouched: it owns its own usage errors, and its aliases must
# survive. The legacy branch below translates flags and aliases into what that
# older build understands.
mode=""
case "${1:-}" in
  app|web|node|hub|update) mode="$1"; shift ;;
esac

if [ "$START" = "extract" ]; then
  # The extraction path unpacks the AppImage into a temporary dir per run.
  export APPIMAGE_EXTRACT_AND_RUN=1
fi

# The window is the only place a WebKitGTK renderer runs. Its DMA-BUF path is
# broken on some drivers - on a 2nd-generation Intel i915 the window paints once
# and then stays black while the web process dumps core - so windowed runs take
# the shared-memory path by default. It is slower to composite, never seen, and
# `ROAT_WEBKIT_DMABUF=1 roat` asks for the DMA-BUF path back. Servers
# (web/node/hub) render nothing, so they are left alone.
if [ -z "${WEBKIT_DISABLE_DMABUF_RENDERER:-}" ] && [ "${ROAT_WEBKIT_DMABUF:-0}" != "1" ]; then
  case "${mode:-app}" in
    app) export WEBKIT_DISABLE_DMABUF_RENDERER=1 ;;
  esac
fi

if [ "$CLI" = "unified" ]; then
  if [ -n "$mode" ]; then exec "$APP" "$mode" "$@"; fi
  exec "$APP" "$@"
fi

# --- build predates the unified CLI -----------------------------------------
# `--node`/`--hub` select the mode here as well: this build has no subcommand
# parser, so they are the only way to reach the relay or the hub directory, and
# leaving them to the final exec would only reopen the desktop window.
case "$mode" in
  web)
    echo "roat: this build has no 'roat web' (installed AppImage predates the unified CLI)." >&2
    echo "      Update the app, then run 'roat web' again." >&2
    exit 2
    ;;
  update)
    # Never fall through to the GUI: this build predates `roat update`.
    echo "roat: this build has no 'roat update' (installed AppImage predates the unified CLI)." >&2
    echo "      Use Settings > Updates in the app, or re-run scripts/install.sh." >&2
    exit 2
    ;;
  node) mode="--node" ;;
  hub)  mode="--hub" ;;
  *) mode="" ;;
esac
# The data-dir variable follows the mode, and `--node`/`--hub` can set the mode
# anywhere on the line, so it is resolved per use instead of once up front.
dir_env() {
  if [ "$mode" = "--hub" ]; then echo ROAT_HUB_DIR; else echo ROAT_NODE_DIR; fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --bind)     export ROAT_BIND="${2:?--bind needs a value}"; shift 2 ;;
    --bind=*)   export ROAT_BIND="${1#--bind=}"; shift ;;
    --data-dir) export "$(dir_env)=${2:?--data-dir needs a value}"; shift 2 ;;
    --data-dir=*) export "$(dir_env)=${1#--data-dir=}"; shift ;;
    --hubs)     export ROAT_HUBS="${2:?--hubs needs a value}"; shift 2 ;;
    --hubs=*)   export ROAT_HUBS="${1#--hubs=}"; shift ;;
    --node) mode="--node"; shift ;;
    --hub)  mode="--hub";  shift ;;
    -h|--help)  legacy_help; exit 0 ;;
    -V|--version)
      echo "roat: --version needs a newer build (this AppImage predates the unified CLI)." >&2
      echo "      AppImage: $APP" >&2
      exit 2
      ;;
    *) echo "roat: unknown argument '$1' for this build." >&2; legacy_help >&2; exit 2 ;;
  esac
done

if [ -n "$mode" ]; then exec "$APP" "$mode"; fi
exec "$APP"
