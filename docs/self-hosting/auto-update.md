# Auto-update

The systemd install path adds a daily timer that installs the newest published relay release, smoke-tests it, swaps it in atomically, and rolls back if the restarted node fails its health check. The updater tracks `node-v*` releases of this repository and installs the `roat-linux-x64` bare binary — there is no AppImage extraction step.

## What gets installed

`node/scripts/install-node.sh` installs the updater to `/usr/local/bin/roat-node-update.sh` (from `node/scripts/update-node.sh`) and copies `node/deploy/roat-node-update.service` and `node/deploy/roat-node-update.timer` into `/etc/systemd/system/`, then runs `systemctl enable --now roat-node-update.timer`.

- `roat-node-update.service` is a `Type=oneshot` unit that runs `/usr/local/bin/roat-node-update.sh` at `Nice=10` and idle I/O priority.
- `roat-node-update.timer` fires `OnCalendar=daily` with `RandomizedDelaySec=2h` and `Persistent=true`.

## What a run does

`node/scripts/update-node.sh`, step by step:

1. **Root check.** Refuses to run as non-root (it writes the installed binary and restarts the service) unless `ROAT_ALLOW_NONROOT=1`. `--check` skips this.
2. **Serialize.** Takes a `flock` on `$ROAT_STATE_DIR/update.lock`; if another run holds it, logs `another update is already running` and exits 0.
3. **Resolve the release.** With no overrides, `GET https://api.github.com/repos/$ROAT_UPDATE_REPO/releases?per_page=30`, parsed with `python3` (the updater requires it, and `install-node.sh` warns when it is missing), picking the newest entry whose `tag_name` starts with `ROAT_UPDATE_TAG_PREFIX` (default `node-v`) and is neither a draft nor a prerelease. `ROAT_UPDATE_TAG` uses a given tag and `ROAT_LOCAL_BINARY` copies a local bare binary — both skip the lookup.
4. **Download.** Fetches `https://github.com/$REPO/releases/download/$TAG/$ROAT_UPDATE_ASSET` (default asset `roat-linux-x64`) with `curl --retry 3`.
5. **SHA-256 compare.** If the candidate's SHA-256 matches the installed binary's, it is a no-op (version/sha256 state are refreshed and it exits).
6. **Smoke test.** Runs the candidate `--node` on a scratch port (first `ROAT_SMOKE_PORT`, default `14001`, retrying `+0..+4`) against a throwaway data dir, waits for a TCP accept, then kills it. A failed smoke test aborts with the installed binary untouched.
7. **Backup.** Copies the currently installed binary to `$ROAT_BIN.bak.<previous version>`.
8. **Atomic swap.** `install -m 0755` the candidate to `$ROAT_BIN.new.$$` then `mv -f` it onto `$ROAT_BIN`; writes the new tag to `$ROAT_STATE_DIR/version` and the SHA-256 to `$ROAT_STATE_DIR/sha256`.
9. **Restart.** `systemctl restart $ROAT_SERVICE` (default `roat-node`); failing that, `pkill -x roat` so a watchdog relaunches the new binary; failing that, starts `/usr/local/bin/roat-node-watchdog.sh`.
10. **Health check + rollback.** Probes the health port (or the unit's `ROAT_BIND` port) for up to ~12s. If it never accepts, it restores the backup, restarts, and exits non-zero.

State lives in `/usr/local/lib/roat-node` (override with `ROAT_STATE_DIR`): `version`, `sha256`, and `update.lock`.

## Rollout gate

`.github/workflows/node-release.yml` runs on `node-v*` tags and creates a **draft** release. The GitHub releases list endpoint never returns drafts, so a draft reaches no node. Publishing the draft in the GitHub UI is the approval step — the timer only ever sees published releases.

## Commands

```sh
sudo roat-node-update.sh            # update now if a newer binary exists
sudo roat-node-update.sh --check    # report latest vs installed, change nothing
journalctl -u roat-node-update -f   # update logs
systemctl list-timers roat-node-update.timer
```

## Opt out

```sh
sudo systemctl disable --now roat-node-update.timer
```

Manual updates (rebuild + re-run the installer, or rebuild the container) still work without the timer — see [systemd.md](systemd.md) and [docker.md](docker.md).

## Docker and container installs

There is no systemd inside the container, so the timer does not apply. Update with `git pull && cd node && docker compose up -d --build`, or run the updater on the host with the restart left to Docker:

```sh
ROAT_SKIP_RESTART=1 sudo node/scripts/update-node.sh
cd node && docker compose up -d
```

Use `ROAT_LOCAL_BINARY=/path/to/roat` to install a binary you already downloaded instead of fetching a release.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `ROAT_UPDATE_REPO` | `TriponOSS/roat` | GitHub repository (`owner/name`) to query |
| `ROAT_UPDATE_TAG_PREFIX` | `node-v` | Only tags starting with this prefix are eligible |
| `ROAT_UPDATE_ASSET` | `roat-linux-x64` | Release asset filename to download |
| `ROAT_UPDATE_TAG` | — | Skip the API lookup; use this tag (testing/mirrors) |
| `ROAT_LOCAL_BINARY` | — | Offline/testing: path to a bare binary, used instead of downloading |
| `ROAT_BIN` | `/usr/local/bin/roat` | Installed binary path |
| `ROAT_SERVICE` | `roat-node` | systemd unit to restart |
| `ROAT_STATE_DIR` | `/usr/local/lib/roat-node` | Holds `version`, `sha256`, `update.lock` |
| `ROAT_SMOKE_PORT` | `14001` | First scratch port for the pre-swap smoke test |
| `ROAT_HEALTH_PORT` | unit `ROAT_BIND` port | Port probed for the post-restart health check |
| `ROAT_SKIP_RESTART` | — | `1`: install only, leave the restart to the supervisor |
| `ROAT_ALLOW_NONROOT` | — | `1`: skip the root check (development runs) |
