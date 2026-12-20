# Cargo workspace

The repository is a single cargo workspace. One `Cargo.lock` at the root pins every Rust dependency; `[workspace.package]` in `Cargo.toml` carries the shared `edition`, `license`, `rust-version`, and `version`.

## Members

| Member | Package | Owns |
| --- | --- | --- |
| `crates/xsro-rs` | `xsro-rs` | The xsro v3 envelope: hybrid X25519 + ML-KEM-1024 HPKE for confidentiality, Ed25519 + ML-DSA-87 signatures for sender authenticity, canonical length-prefixed encoding. Wire-compatible with the TypeScript reference. |
| `crates/roat-core` | `roat-core` | Everything between crypto and UI: `identity`, sealed `state`, the `engine` (`Core`), the relay server (`relay`), and the hub server + client (`hub`). |
| `backend` | `roat-backend` | The Tauri 2 app: `main.rs` (the `roat web`/`roat node`/`roat hub` entry), the command surface and `run()` in `lib.rs`, bundling config in `tauri.conf.json`. |
| `node` | `roat-node` | The slim deployment binary (`bin roat`, `node/src/main.rs`). Wraps `roat-core`'s relay and hub servers with no GUI. |

`node/Cargo.toml` inherits `edition` and `license` from `[workspace.package]` but pins its own `version = "0.2.0"`: the relay ships on `node-v*` tags on its own cadence, independent of the app's workspace version.

## Why `crates/` is shared

`backend` and `node` both depend on `crates/roat-core` (and `roat-core` depends on `crates/xsro-rs`). There is one copy of the relay, hub, engine, and envelope code, linked by both binaries — no vendored duplicate and no sync step. The wire format and the mailbox/hub protocol are therefore identical by construction: whatever the app can talk to, the node serves, and vice versa.

The `crates/` directory is the shared contract. Do not copy `roat-core` or `xsro-rs` into another directory to diverge them; change the crate and both binaries pick it up.

## Adding a dependency

Add it to the member that uses it — `crates/xsro-rs/Cargo.toml`, `crates/roat-core/Cargo.toml`, `backend/Cargo.toml`, or `node/Cargo.toml` — and commit the resulting root `Cargo.lock`. Nothing goes in a `[workspace.dependencies]` table today; versions are declared per member. Keep CI's `--locked` flag in mind: a dependency change without an updated `Cargo.lock` fails the build.

## Edition and MSRV

Edition **2021**; MSRV **1.87**, set once in `[workspace.package]` and inherited by every member. CI installs `stable` and compiles with `-D warnings`, so clippy lints are hard failures.

## Where a change belongs

| Change | Lives in |
| --- | --- |
| Envelope format, key derivation, signing | `crates/xsro-rs` |
| Relay protocol, mailbox handling, hub directory, engine logic, sealed state | `crates/roat-core` |
| App screen, Tauri command, snapshot shape | `backend` (+ `frontend`) |
| Deployment-only behavior: listen defaults, systemd units, Docker, install/update scripts | `node` |

A wire-format change touches `crates/xsro-rs` or `crates/roat-core` and must keep both the app and the node speaking it; there is no separate protocol repo to update.
