# Monorepo

`TriponOSS/roat` is the single repository for the roat messenger: the desktop app, the relay node, and the hub directory. This page records where the former `TriponOSS/roat-node` repository went, and why the workspace is arranged the way it is.

## Why one repository

The relay side used to be a separate repository that carried its own copy of `crates/roat-core` and `crates/xsro-rs`, policed by `scripts/check-node-core-sync.sh`. The envelope, descriptor and invite bytes are a shared contract: if the copies drift, clients and nodes stop interoperating. The copies also dragged along a Dockerfile that built the app (`COPY frontend/`, `COPY backend/`, `-p roat-backend`) inside a repository that had neither directory, duplicated systemd units and installers that had already drifted apart, a second `Cargo.lock`, a second CI workflow, and a `v0.1.0` tag colliding with the app's `v0.1.0`.

One repository, one cargo workspace, one copy of each crate removes that class of bug: the relay links the same `roat-core` the app links, and `cargo build -p roat-node` in CI proves it on every push.

## Layout

| Path | Contents |
| --- | --- |
| `crates/roat-core` | Relay/mailbox core, hub server + client, identity, sealed state, engine. Owns all core tests and `examples/`. |
| `crates/xsro-rs` | xsro envelope crypto, validated against `fixtures/ts_vector.json`. |
| `backend/` | Tauri v2 app binary `roat-backend` (also `--node` / `--hub`). |
| `frontend/` | Vite + React UI. |
| `node/` | Former roat-node repository: `src/main.rs` (binary `roat`), `Dockerfile`, `docker-compose.yml`, `deploy/` units, `scripts/`, `README.md`. |
| `scripts/` | `install.sh` / `install.ps1` app installers; they delegate node/hub installs to `node/scripts/`. |
| `docs/` | All guides. |
| `docs/self-hosting/` | Was `HOSTING.md` at the repository root. |

Workspace members: `crates/xsro-rs`, `crates/roat-core`, `backend`, `node`. Versions are independent: the app is `0.6.x` (workspace version, mirrored into `backend/tauri.conf.json`), the relay is `0.2.x` (declared in `node/Cargo.toml`).

## Import history

The former repository's history was imported with `git subtree add --prefix=node`, which preserves the app's commit ids and tags and keeps the relay's commits reachable under `node/`:

```sh
git remote add node https://github.com/TriponOSS/roat-node.git
git subtree add --prefix=node node main -m "chore(monorepo): import roat-node history under node/"
```

`git log -- node/` still shows the relay's own commits. Its `v0.1.0` tag was renamed `node-v0.1.0` because the app already owns `v0.1.0`.

## What was consolidated

Nothing was dropped from history — every path below is still readable at the pre-restructure commit, and in the archived `TriponOSS/roat-node` repository.

| Former path | Now | Why |
| --- | --- | --- |
| `roat-node/crates/roat-core`, `roat-node/crates/xsro-rs` | `crates/roat-core`, `crates/xsro-rs` | byte-identical copies of the app's crates |
| `roat-node/node/` (the relay crate) | `node/` | flattened, so the package sits at `node/` |
| `roat-node/Dockerfile` | `node/Dockerfile` | rewritten to build `-p roat-node` |
| root `Dockerfile`, `docker-compose.yml` | `node/Dockerfile`, `node/docker-compose.yml` | they are relay artifacts; compose builds with the repository root as context |
| root `deploy/*.service` | `node/deploy/` | identical to the relay repo's units |
| root `scripts/install-node.sh`, `install-hub.sh`, `run-node.sh` | `node/scripts/` | the relay copies were newer (they wire the auto-updater) |
| `HOSTING.md` (root and relay repo) | `docs/self-hosting/` | guides live in `docs/` |
| `roat-node/.github/workflows/ci.yml` | `.github/workflows/ci.yml` | its steps are covered by the workspace job, which now also builds `-p roat-node` |
| `roat-node/.github/workflows/release.yml` | `.github/workflows/node-release.yml` | retargeted at `node-v*` tags |
| `scripts/check-node-core-sync.sh` | removed | with one copy of each crate there is nothing left to compare |
| `roat-node/{LICENSE,HOSTING.md,assets/logo.svg,fixtures/ts_vector.json,.gitignore}` | root `LICENSE`, `docs/self-hosting/`, `assets/`, `fixtures/`, root `.gitignore` | byte-identical duplicates (`*.key` and `*.sealed` were already ignored at the root) |

## Tags

| Stream | Tag | Workflow | Artifacts |
| --- | --- | --- | --- |
| Desktop app | `v0.6.x` | `.github/workflows/release.yml` (tauri-action) | `.deb`, `.rpm`, AppImage, `.msi`, `setup.exe` |
| Relay node | `node-v0.2.x` | `.github/workflows/node-release.yml` | `roat-linux-x64`, `roat-windows-x64.exe` |

`v*` cannot match `node-v*`, so the two release workflows never fire for each other's tags. Both workflows publish drafts first; publishing is the rollout gate for the app download page and for node auto-updates.

## Retiring the old repository

`TriponOSS/roat-node` stays reachable — archive it, do not delete it: its `v0.1.0` release assets, tag and issue links keep resolving only while the repository exists. Steps:

1. Land the monorepo merge in `TriponOSS/roat` (`main`).
2. Replace the old repository's `README.md` with the pointer below and push.
3. GitHub → **Settings → General → Danger Zone → Archive this repository**, and update the description to `Moved to TriponOSS/roat — see node/`.

The pointer README:

```markdown
# roat-node — moved

This repository was merged into the roat monorepo and is **archived**. The relay node and hub now live in [`TriponOSS/roat/node/`](https://github.com/TriponOSS/roat/tree/main/node):

- relay code, `Cargo.toml` (package `roat-node`, binary `roat`) — `node/`
- container image — `node/Dockerfile`, `node/docker-compose.yml`
- systemd units — `node/deploy/`
- install / update scripts — `node/scripts/`
- guides — [`docs/self-hosting/`](https://github.com/TriponOSS/roat/tree/main/docs/self-hosting)

The full history of this repository is preserved inside the monorepo under `node/`
(imported with `git subtree add`), and the last release cut here (`v0.1.0`) is kept
as the tag `node-v0.1.0` in the monorepo. Relay releases continue as `node-v*` tags
from [`TriponOSS/roat`](https://github.com/TriponOSS/roat/releases).

Issues and pull requests: please open them against [`TriponOSS/roat`](https://github.com/TriponOSS/roat/issues).
```
