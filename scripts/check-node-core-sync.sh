#!/usr/bin/env bash
# Drift check: ../roat-node carries its own copy of crates/roat-core +
# crates/xsro-rs (deployment repo). The wire format must stay identical
# or nodes and clients stop interoperating — drift must be loud, never
# silent. Usage: scripts/check-node-core-sync.sh [path-to-roat-node]
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE_DIR="${1:-$ROOT/../roat-node}"
fail=0
for crate in roat-core xsro-rs; do
  echo "== crates/$crate =="
  # src/ only: examples/tests legitimately differ (tests live upstream).
  if ! diff -rq "$ROOT/crates/$crate/src" "$NODE_DIR/crates/$crate/src" >/dev/null 2>&1; then
    diff -rq "$ROOT/crates/$crate/src" "$NODE_DIR/crates/$crate/src" || true
    echo "DRIFT: $crate/src differs between roat and roat-node."
    fail=1
  else
    echo "in sync"
  fi
done
if [ "$fail" -ne 0 ]; then
  echo
  echo "Sync deliberately file-by-file: cp <file> into ../roat-node/crates/<crate>/src/"
  echo "and rebuild the node binary. Do not let the copies diverge unnoticed:"
  echo "invite kinds, descriptor fields and envelope bytes are a shared contract."
  exit 1
fi
echo "core copies in sync"
