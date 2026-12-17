# Development

Everything you need to build, run, and check the roat monorepo: the Tauri desktop app plus the relay node binary it shares code with.

## Prerequisites

- **Rust 1.87+** — the workspace MSRV (`rust-version` in `Cargo.toml`).
- **Node.js 22+** — required by the frontend and CI (`node-version: 22` in `.github/workflows/ci.yml`).
- **Linux only:** the Tauri/webkit build dependencies. On Debian/Ubuntu:

  ```sh
  sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev \
    libjavascriptcoregtk-4.1-dev librsvg2-dev patchelf
  ```

  (macOS uses the system WebKit; Windows needs the WebView2 runtime already present on modern builds.)

## The four commands that matter

These are exactly what CI runs (`.github/workflows/ci.yml`) and what a PR must pass:

```sh
cargo fmt --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
npm --prefix frontend run build
```

Run them from the repository root. `npm --prefix frontend run build` runs the frontend's `build` script (`tsc --noEmit && vite build`).

## Run the app

```sh
git clone https://github.com/TriponOSS/roat.git
cd roat/frontend
npm install
npm run tauri:dev
```

The `tauri:dev` and `tauri:build` scripts start with `cd ..` because the Tauri CLI only resolves `backend/tauri.conf.json` from the repository root — from `frontend/` it would not find the config.

Frontend-only iteration (no Rust build) is faster:

```sh
cd frontend
npm run dev
```

That serves Vite on `http://localhost:1420`; the running app can be pointed at it, but a full window needs `npm run tauri:dev`.

## Where to go next

- [workspace.md](workspace.md) — the cargo workspace, its members, and where a change belongs.
- [frontend.md](frontend.md) — Vite/React/Tailwind layout and how the two halves wire together.
- [testing.md](testing.md) — the test suites, running a single test or example, and what CI covers.
- [../releasing.md](../releasing.md) — cutting an app or node release.
- [../self-hosting/README.md](../self-hosting/README.md) — running a relay node or hub.
- [../../CONTRIBUTING.md](../../CONTRIBUTING.md) — branch, PR, and commit conventions.
