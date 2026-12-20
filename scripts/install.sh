#!/usr/bin/env sh
# roat installer for Linux and macOS.
#
# Interactive:   ./scripts/install.sh
# Non-interactive:
#   ./scripts/install.sh client                 # desktop app
#   sudo ./scripts/install.sh node --bind 0.0.0.0:4001
#   sudo ./scripts/install.sh hub  --bind 0.0.0.0:4002
#   ./scripts/install.sh client --version v0.6.10
#
# Windows: use scripts/install.ps1 instead.
set -eu

REPO="TriponOSS/roat"
VERSION="${ROAT_VERSION:-}"
MODE=""
BIND=""
DATA_DIR=""
ASSUME_YES=0

usage() {
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
}

# --- args ---
while [ $# -gt 0 ]; do
  case "$1" in
    client|node|hub) MODE="$1" ;;
    --bind) BIND="${2:-}"; shift ;;
    --bind=*) BIND="${1#--bind=}" ;;
    --dir) DATA_DIR="${2:-}"; shift ;;
    --dir=*) DATA_DIR="${1#--dir=}" ;;
    --version) VERSION="${2:-}"; shift ;;
    --version=*) VERSION="${1#--version=}" ;;
    -y|--yes) ASSUME_YES=1 ;;
    -h|--help) usage ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

# --- detect platform ---
OS="$(uname -s)"
ARCH="$(uname -m)"
case "$OS" in
  Linux*)  PLATFORM=linux ;;
  Darwin*) PLATFORM=macos ;;
  *) die "unsupported OS '$OS' - on Windows run scripts/install.ps1 in PowerShell" ;;
esac
case "$ARCH" in
  x86_64|amd64) ARCH_DEB=amd64 ;;
  aarch64|arm64) ARCH_DEB=arm64 ;;
  *) die "unsupported CPU '$ARCH'" ;;
esac
say "Detected: $PLATFORM / $ARCH"

if [ -z "$MODE" ]; then
  say ""
  say "What do you want to install?"
  say "  1) roat client   - the desktop messenger app"
  say "  2) relay node    - stores sealed mailboxes for others (server)"
  say "  3) hub           - node directory, no mailboxes (server)"
  say "  q) quit"
  printf 'Choose [1-3]: '
  choice=""
  read -r choice || true
  case "$choice" in
    1) MODE=client ;;
    2) MODE=node ;;
    3) MODE=hub ;;
    q|Q|"") say "Nothing to do."; exit 0 ;;
    *) die "invalid choice '$choice'" ;;
  esac
fi

# --- latest release version ---
if [ -z "$VERSION" ] && [ "$MODE" = client ]; then
  if have gh; then
    VERSION="$(gh release view -R "$REPO" --json tagName -q .tagName 2>/dev/null || true)"
  fi
  if [ -z "$VERSION" ] && have curl; then
    loc="$(curl -fsSI "https://github.com/$REPO/releases/latest" | tr -d '\r' | awk 'tolower($1)=="location:"{print $2}' | tail -1)"
    VERSION="${loc##*/}"
  fi
  [ -n "$VERSION" ] || die "could not determine the latest release - pass --version vX.Y.Z"
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM

download() {
  # download <url> <dest>
  if have curl; then curl -fL --retry 2 -o "$2" "$1"
  elif have wget; then wget -O "$2" "$1"
  else die "need curl or wget to download"
  fi
  [ -s "$2" ] || die "download failed (empty file): $1"
}

# ---------------------------------------------------------------------------
# client
# ---------------------------------------------------------------------------
install_client() {
  if [ "$PLATFORM" = macos ]; then
    die "no macOS build is published yet. Build from source: cd frontend && npm install && npm run tauri:build"
  fi
  if [ "$ARCH_DEB" != amd64 ]; then
    die "no $ARCH Linux build is published yet. Build from source: cd frontend && npm install && npm run tauri:build"
  fi
  VER_NUM="${VERSION#v}"
  BASE="https://github.com/$REPO/releases/download/$VERSION"

  prefer_deb=0
  if have apt || have dpkg; then prefer_deb=1; fi
  prefer_rpm=0
  if have dnf || have rpm; then prefer_rpm=1; fi

  say ""
  say "Install roat client $VERSION for Linux ($ARCH)..."
  if [ "$prefer_deb" = 1 ]; then
    FILE="roat_${VER_NUM}_amd64.deb"
    download "$BASE/$FILE" "$TMP/$FILE"
    say "Installing $FILE (needs sudo)..."
    if have apt; then sudo apt-get install -y "$TMP/$FILE"
    else sudo dpkg -i "$TMP/$FILE"; fi
    say "Done. Launch 'roat' from your app menu."
  elif [ "$prefer_rpm" = 1 ]; then
    FILE="roat-${VER_NUM}-1.x86_64.rpm"
    download "$BASE/$FILE" "$TMP/$FILE"
    say "Installing $FILE (needs sudo)..."
    if have dnf; then sudo dnf install -y "$TMP/$FILE"
    else sudo rpm -Uvh "$TMP/$FILE"; fi
    say "Done. Launch 'roat' from your app menu."
  else
    FILE="roat_${VER_NUM}_amd64.AppImage"
    BIN_DIR="${HOME}/.local/bin"
    LAUNCHER_SRC="$(dirname "$0")/roat-launcher.sh"
    mkdir -p "$BIN_DIR"
    download "$BASE/$FILE" "$BIN_DIR/roat.AppImage"
    chmod +x "$BIN_DIR/roat.AppImage"

    # `roat` is the launcher, not the AppImage: it carries every mode
    # (app|web|node|hub), keeps working when FUSE refuses to mount the AppImage,
    # and translates the modes for a build older than the unified CLI.
    if [ -f "$LAUNCHER_SRC" ]; then
      install -m 755 "$LAUNCHER_SRC" "$BIN_DIR/roat"
      say "Installed: $BIN_DIR/roat.appimage (squashfs) and $BIN_DIR/roat (launcher)"
    else
      say "Installed: $BIN_DIR/roat.AppImage"
      say "warning: $LAUNCHER_SRC is missing, so no 'roat' launcher was installed" >&2
    fi

    # Desktop entry + icon, so the app is in the menu and the launcher command is
    # what the menu runs.
    APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}"
    ICON_SRC="$(dirname "$0")/../frontend/public/logo.png"
    [ -f "$ICON_SRC" ] || ICON_SRC="$(dirname "$0")/../backend/icons/icon.png"
    if [ -f "$ICON_SRC" ]; then
      mkdir -p "$APP_DIR/icons/hicolor/512x512/apps"
      install -m 644 "$ICON_SRC" "$APP_DIR/icons/hicolor/512x512/apps/roat.png"
    fi
    mkdir -p "$APP_DIR/applications"
    cat >"$APP_DIR/applications/roat.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Roat
Comment=Decentralized messenger
Exec=${BIN_DIR}/roat app
TryExec=${BIN_DIR}/roat
Icon=roat
Categories=Network;Chat;InstantMessaging;
Terminal=false
StartupWMClass=roat-backend
DESKTOP
    have update-desktop-database && update-desktop-database "$APP_DIR/applications" >/dev/null 2>&1 || true
    say "Installed: $APP_DIR/applications/roat.desktop"
    case ":${PATH}:" in
      *":$BIN_DIR:"*) say "Run it with: roat" ;;
      *) say "Add $BIN_DIR to your PATH, then run: roat" ;;
    esac
  fi
}

# ---------------------------------------------------------------------------
# node / hub - reuses node/scripts/install-node.sh and node/scripts/install-hub.sh
# ---------------------------------------------------------------------------
find_server_binary() {
  if [ -n "${ROAT_BINARY:-}" ] && [ -f "$ROAT_BINARY" ]; then printf '%s' "$ROAT_BINARY"; return; fi
  for c in ./target/release/roat ./target/release/roat-backend ./dist/roat \
           "$(dirname "$0")/../target/release/roat" "$(dirname "$0")/../target/release/roat-backend" "$(dirname "$0")/../dist/roat"; do
    if [ -x "$c" ]; then printf '%s' "$c"; return; fi
  done
  if have roat; then command -v roat; return; fi
  printf ''
}

install_server() {
  if [ "$PLATFORM" = macos ]; then
    die "the node installer targets Linux (systemd). On macOS run the relay manually: roat node"
  fi
  BIN="$(find_server_binary)"
  if [ -z "$BIN" ]; then
    if have cargo && [ -f "$(dirname "$0")/../Cargo.toml" ]; then
      say "No roat binary found - building the relay from source (cargo build --release -p roat-node)..."
      ( cd "$(dirname "$0")/.." && cargo build --release -p roat-node )
      BIN="$(dirname "$0")/../target/release/roat"
    else
      die "no roat binary found. Build one (cargo build --release -p roat-node) or set ROAT_BINARY=/path/to/binary"
    fi
  fi
  say "Using binary: $BIN"
  if [ "$MODE" = node ]; then
    SCRIPT="$(dirname "$0")/../node/scripts/install-node.sh"
    DEF_BIND=0.0.0.0:4001
    DEF_DIR=/var/lib/roat-node
  else
    SCRIPT="$(dirname "$0")/../node/scripts/install-hub.sh"
    DEF_BIND=0.0.0.0:4002
    DEF_DIR=/var/lib/roat-hub
  fi
  [ -f "$SCRIPT" ] || die "missing $SCRIPT (run scripts/install.sh from a checkout of the roat repo)"
  BIND="${BIND:-$DEF_BIND}"
  DATA_DIR="${DATA_DIR:-$DEF_DIR}"

  if [ "$ASSUME_YES" != 1 ]; then
    say ""
    say "About to install the roat $MODE:"
    say "  bind:  $BIND"
    say "  data:  $DATA_DIR"
    say "  open  $BIND to the internet (firewall / port forward) so clients can reach it."
    printf 'Continue? [y/N] '
    ans=""; read -r ans || true
    case "$ans" in y|Y|yes|YES) ;; *) say "Cancelled."; exit 0 ;; esac
  fi
  if [ "$(id -u)" -eq 0 ]; then
    if [ "$MODE" = node ]; then ROAT_NODE_DIR="$DATA_DIR" sh "$SCRIPT" "$BIN" "$BIND"
    else ROAT_HUB_DIR="$DATA_DIR" sh "$SCRIPT" "$BIN" "$BIND"; fi
  else
    say "Requesting sudo to install the service..."
    if [ "$MODE" = node ]; then sudo ROAT_NODE_DIR="$DATA_DIR" sh "$SCRIPT" "$BIN" "$BIND"
    else sudo ROAT_HUB_DIR="$DATA_DIR" sh "$SCRIPT" "$BIN" "$BIND"; fi
  fi
}

case "$MODE" in
  client) install_client ;;
  node|hub) install_server ;;
esac
