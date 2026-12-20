# Frontend

The UI is Vite + React 19 + Tailwind v4 + TypeScript under `frontend/`. It renders inside the Tauri webview; there is no browser backend — every privileged action crosses into Rust through Tauri commands.

## Layout

```
frontend/
  index.html
  vite.config.ts      react() + @tailwindcss/vite; server.port 1420, strictPort
  tsconfig.json
  package.json
  public/
  src/
    main.tsx          React root + a render-error boundary (never a silent black window)
    App.tsx           the application shell and screens
    api.ts            Tauri invoke wrapper (call) + snapshot normalization
    types.ts          snapshot and payload types
    index.css         Tailwind entry (@import "tailwindcss") + @theme tokens
    components.tsx, icons.tsx, appearance.ts, markdown.tsx, emoji.ts, qrScan.ts, utils.ts
```

## Scripts (`frontend/package.json`)

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `vite --port 1420 --strictPort` | Frontend dev server only |
| `build` | `tsc --noEmit && vite build` | Type-check then bundle to `frontend/dist` |
| `tauri:dev` | `cd .. && tauri dev` | Full app: Vite server + Rust backend |
| `tauri:build` | `cd .. && tauri build` | Production app bundle |

`tauri:dev`/`tauri:build` `cd ..` on purpose: the Tauri CLI only resolves `backend/tauri.conf.json` when run from the repository root.

The dev server is fixed to port **1420** with `strictPort: true` (in both `vite.config.ts` and the `dev` script), matching `backend/tauri.conf.json`'s `devUrl`. If 1420 is taken, `npm run dev` fails instead of silently moving to another port, which keeps the webview and the server in sync.

## `backend/tauri.conf.json`

- `build.beforeDevCommand`: `npm run dev`; `build.devUrl`: `http://localhost:1420`.
- `build.beforeBuildCommand`: `npm run build`; `build.frontendDist`: `../frontend/dist` (relative to `backend/`).
- `app.windows[0]`: title `roat`, `decorations: false`, 1150×780, min 800×560, `backgroundColor` `#111111`.
- `app.security.csp`:

  ```
  default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:;
  style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' ipc:
  http://ipc.localhost https: wss:; script-src 'self'
  ```

- `version` must equal the workspace version (`ci.yml` checks this).
- `bundle.targets`: `all` (deb/rpm/AppImage on Linux, msi/exe on Windows).

## Browser preview (dev only)

Every privileged call crosses into Tauri, so the plain dev server cannot render the app on its own. `src/devPreview.ts` fills that gap: with the dev server running, `http://localhost:1420/?preview` installs a minimal `window.__TAURI_INTERNALS__` shim that answers the boot commands from a fixture snapshot (contacts, a group, one server with channels, relay and hub status, a friend request, drafts, a queued outbox entry).

```sh
cd frontend && npm run dev
# then open http://localhost:1420/?preview
```

- Use it for layout, spacing, type, and colour work: it renders the real components against real snapshot shapes.
- It is not a behaviour harness. Mutating commands are accepted and ignored, so the fixture never reflects a change; anything touching the core, the relay, or persistence has to be checked in the app itself (`npm run tauri:dev` from `frontend/`).
- Two gates keep it out of releases: it loads only when `import.meta.env.DEV` is true and the page is not inside Tauri, and the import is dynamic, so no fixture code lands in a production build.

## How the two halves wire together

The Rust command surface is the app-internal API. Commands are declared in `backend/src/lib.rs` and registered in one `tauri::generate_handler![…]` inside `run()` (`backend/src/lib.rs`); shared state (the `Core`, keys, lock flags, hubs, directory) lives in a managed `SharedState`. `backend/src/main.rs` routes `roat web`/`roat node`/`roat hub` to `roat-core` and otherwise calls `roat_backend::run()`.

The TypeScript side calls those commands through one wrapper, `call()` in `frontend/src/api.ts`, which invokes `@tauri-apps/api/core`'s `invoke` and retries `"core_busy"` failures (the backend poll loop briefly holds the core during network sync) before surfacing other errors. `App.tsx` reaches the backend only through `call(...)`.

## Offline-first state

The app keeps its entire state — identity, contacts, groups, servers, drafts, history — in a single sealed file, `state.sealed`, in the app data directory, written through `crates/roat-core`'s sealed-state functions (Argon2id-derived key, XChaCha20-Poly1305). Optional auto-unlock wraps the state key with a device key at `device.key` (mode 0600); deleting it forces recovery-phrase unlock. There is no server-side store: outgoing messages queue in the sealed outbox and retry, and the app stays usable with no relay reachable. See [../self-hosting/README.md](../self-hosting/README.md) for what a relay does and does not hold.
