# Testing

Run the whole workspace suite from the repository root:

```sh
cargo test --workspace --locked
```

Everything below runs under that command (except the two live, opt-in checks). Tests use loopback TCP relays and temporary directories, so they need no network and no running node.

## `crates/roat-core/tests/`

| File | Test | Covers |
| --- | --- | --- |
| `loopback.rs` | `dm_and_group_over_relay` | Full 1:1 DM and group lifecycle over a real relay socket (register, send, poll, read). |
| `server_loopback.rs` | `server_sync_and_hostile_paths` | Server/channel descriptors, membership sync, and rejection of malformed input. |
| `sealed.rs` | `sealed_modes_roundtrip` | Sealed-state persistence modes (passphrase, seed, device key) round-trip through save/load. |
| `hub_loopback.rs` | `hub_register_heartbeat_list_and_tamper_rejection` | Hub register → heartbeat → directory list, and rejection of a tampered descriptor. |
| `hostile_relay.rs` | `hostile_relay_paths`, `corrupt_nonce_load_errors` | Relay rejects bad auth signatures, replayed/mismatched tokens, and tampered envelopes; sealed state with a corrupt nonce fails to load. |
| `http_relay.rs` | `http_poll_roundtrip_against_loopback_worker` | HTTPS/HTTP relay transport (Worker-style `https://…` addresses) poll round-trip; `live_https_worker_poll_unregistered` is `#[ignore]`d and needs `ROAT_LIVE_HTTPS_NODE`. |
| `invite_loopback.rs` | `invite_redeem_group_and_server` | Sealed invite codes that carry a relay node, redeemed into a group and a server. |
| `boot_poll_timing.rs` | `poll_all_register_is_concurrent` | Boot path: registration/fetch against several relays runs concurrently, so a slow relay does not multiply startup time. |

## `crates/xsro-rs`

`src/tests.rs` holds the TS-interop test `ts_fixture_decrypts_and_key_ids_match` (and `roundtrip_and_wrong_signer_rejected`). It reads `fixtures/ts_vector.json` — a vector produced by the TypeScript reference implementation — decrypts it, and asserts the Rust key IDs match, so the Rust envelope stays wire-compatible with the reference.

## Multi-identity end-to-end

`crates/roat-core/examples/multi_bot.rs` is a three-bot end-to-end run against a **live** relay. Start a relay, then:

```sh
ROAT_LIVE_ADDR=127.0.0.1:4001 cargo run --release -p roat-core --example multi_bot
```

Other examples in `crates/roat-core/examples/` are operator/debug helpers, not part of CI: `live.rs` (single live proof against a relay), `watch_bot.rs` (a polling bot), `dump_card.rs` (print a contact card from sealed state), and `bench_create.rs` (identity/seal timings).

## Running a single test or example

```sh
cargo test -p roat-core --test loopback            # one integration test file
cargo test -p roat-core --test loopback dm_and_group_over_relay   # one test by name
cargo test -p xsro-rs                              # the crate's tests
cargo run -p roat-core --example multi_bot         # an example (needs ROAT_LIVE_ADDR)
```

## What CI runs

`.github/workflows/ci.yml` runs on every pull request, and on every push to `main`. Feature-branch pushes are covered by their pull request, and a new push cancels the previous run for the same branch (except on `main`, where every merge is verified on its own):

- Rust job: `cargo fmt --check`, then `cargo clippy --workspace --all-targets --locked -- -D warnings`, then `cargo test --workspace --locked`. It also asserts the workspace version equals `backend/tauri.conf.json`'s version.
- Frontend job: `npm --prefix frontend ci` then `npm --prefix frontend run build`.

The live `#[ignore]`d HTTPS test and the `multi_bot` example are not run by CI.
