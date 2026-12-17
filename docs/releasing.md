# Releasing

roat ships two independent release streams from this one repository:

- **App** — tag `v0.x.y`. Builds the Tauri desktop installers.
- **Relay node** — tag `node-v0.x.y`. Builds the standalone `roat` relay/hub binary.

The tag determines which workflow runs. The app version comes from `[workspace.package]` in `Cargo.toml`; `node/Cargo.toml` pins its own `version` (currently `0.2.0`) and ships independently on `node-v*` tags.

## App releases

Trigger: pushing a `v0.x.y` tag runs `.github/workflows/release.yml`.

It builds on `ubuntu-22.04` and `windows-latest` for `x86_64-unknown-linux-gnu` and `x86_64-pc-windows-msvc`, installs the Linux Tauri dependencies plus `libssl-dev`, and runs `tauri-apps/tauri-action`. The action bundles with `targets: "all"` — **deb, rpm, AppImage** on Linux and **msi, exe** on Windows — and publishes the release (`releaseDraft: false`).

### Version sync

`crates/…` and `backend` take their version from `Cargo.toml`'s `[workspace.package].version`; `backend/tauri.conf.json` has its own `version` field that drives the installer version. CI's `rust` job fails unless the two are equal:

```
Version sync (Cargo workspace vs tauri.conf.json)
```

`frontend/package.json` also carries the version — keep it in step for clarity, though CI does not enforce that one.

### Steps to cut an app release

1. Bump `version` in `Cargo.toml` (`[workspace.package]`), `backend/tauri.conf.json`, and `frontend/package.json` to the same `X.Y.Z`.
2. Run the pre-flight checklist below; commit.
3. Tag and push:

   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

4. `.github/workflows/release.yml` publishes the release and its installers. `scripts/install.sh` / `scripts/install.ps1` pull the latest release, so newly installed clients pick it up.

The workflow refuses to build when the tag does not match the version in `Cargo.toml` (`[workspace.package]`) and `backend/tauri.conf.json`, so a mislabelled release fails in CI instead of shipping.

## Node releases

Trigger: pushing a `node-vX.Y.Z` tag (the workflow filters `node-v*`) runs `.github/workflows/node-release.yml`.

It builds `cargo build --release --locked -p roat-node` on `ubuntu-latest` and `windows-latest`, stages the binary as **`roat-linux-x64`** and **`roat-windows-x64.exe`**, and creates a **draft** release (`draft: true`) named `roat-node <tag>`. The binary is the slim relay/hub: `roat --node` and `roat --hub`.

### Steps to cut a node release

1. Run the pre-flight checklist below; commit.
2. Tag and push:

   ```sh
   git tag node-vX.Y.Z
   git push origin node-vX.Y.Z
   ```

3. The workflow builds the binaries into a draft release. Review the assets in the GitHub UI and **publish** the draft to make it live.

The workflow refuses to build when the tag does not match `version` in `node/Cargo.toml`, so a relay release cannot ship under a version the binary does not report.

### Rollout gate

A release reaches the world only when it is published, not while it is a draft. The node auto-updater (`node/scripts/update-node.sh`, installed by `node/scripts/install-node.sh` and driven daily by `node/deploy/roat-node-update.timer`) queries the releases API for the newest published `node-v*` release (neither draft nor prerelease) and downloads its `roat-linux-x64` asset. Drafts never appear in the API response, so publishing the draft that `node-release.yml` created is the manual approval step for rollout. The updater smoke-tests the candidate, swaps it in atomically, restarts the node, and rolls back to the previous binary if the node fails its health check. `ROAT_UPDATE_TAG_PREFIX` and `ROAT_UPDATE_ASSET` override the tag prefix and asset name.

For manual deployments, build locally and install, or build the slim relay image:

```sh
cargo build --release -p roat-node
sudo node/scripts/install-node.sh ./target/release/roat

# container: build context is the repository root
docker build -f node/Dockerfile -t roat-node:latest .
# or, from node/:
docker compose up -d --build
```

See [self-hosting/README.md](self-hosting/README.md) for node/hub deployment and configuration.

## Pre-flight checklist

Both streams:

- [ ] `cargo fmt --check` is clean.
- [ ] `cargo clippy --workspace --all-targets --locked -- -D warnings` is clean.
- [ ] `cargo test --workspace --locked` passes.
- [ ] `npm --prefix frontend run build` succeeds.
- [ ] For an app release: `Cargo.toml` and `backend/tauri.conf.json` versions match (CI enforces this).
- [ ] The tag matches the stream (`vX.Y.Z` for the app, `node-vX.Y.Z` for the node).

## Rollback

- **App:** delete the GitHub release (and the tag) to withdraw the installers, or ship a fixed patch release. Desktop clients keep the installed build until the next update.
- **Node:** delete the draft before publishing to cancel it, or delete/unpublish the release after. The auto-updater never installs a release it cannot see, and reverts itself if a newly installed binary fails its health check; installed nodes can be repointed with `sudo roat-node-update.sh` (or reinstalled) once a fixed release is published.
