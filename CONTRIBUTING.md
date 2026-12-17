# Contributing

Thanks for helping roat. This is a public, MIT-licensed Rust + Tauri project; the same repository holds the desktop app and the relay node it talks to.

## Set up

Follow [docs/development/README.md](docs/development/README.md): install Rust 1.87+, Node 22+, and (on Linux) the Tauri build dependencies, then run the app with `cd frontend && npm install && npm run tauri:dev`.

## What must pass before review

Run these from the repository root; they are exactly what CI runs (`.github/workflows/ci.yml`):

```sh
cargo fmt --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
npm --prefix frontend run build
```

A PR with a red check will not be reviewed until it is green. Clippy runs with `-D warnings`, so lints are errors.

## Branch and PR flow

1. Branch from the default branch (`feat/…`, `fix/…`, etc.).
2. Make the change, keeping commits focused.
3. Push and open a pull request describing what changed and why. Link the issue it closes if there is one.
4. Keep the PR limited to the change: no unrelated reformatting or drive-by edits.

## Commit style

The history uses an imperative subject with a type prefix, optionally scoped to the area:

```
feat: add server channels to the file picker
fix(ci): publish releases instead of drafting them
fix(test): expire outbox backoff for queued channel invite
docs: core-copy sync contract with the app repo
chore(monorepo): import roat-node history under node/
refactor: simplify UI chrome
```

Use **`feat:`**, **`fix:`**, **`docs:`**, **`chore:`**, **`refactor:`**, or **`style:`**; add a scope in parentheses when it helps (`fix(ci):`, `feat(node):`). Write the subject in the imperative mood, lower-case after the prefix.

## Docs live in `docs/`

Documentation lives under `docs/`. When behavior changes, update the page that owns it rather than adding a new file: development topics in `docs/development/`, releases in `docs/releasing.md`, deployment in `docs/self-hosting/`. Keep claims tied to the code and avoid documenting behavior that does not exist yet.

## Shared `crates/` — no copies

`crates/xsro-rs` (envelopes) and `crates/roat-core` (engine, relay, hub, state) are shared by the app (`backend`) and the node (`node`) as one copy — that is what keeps the wire contract identical on both ends. Do not vendor, fork, or duplicate these crates to diverge them; change the crate and both binaries link the same code. See [docs/development/workspace.md](docs/development/workspace.md).

## Where to ask

Open a GitHub issue for bugs, questions, or proposals. For security-sensitive reports, describe the issue without posting secrets or live keys.
