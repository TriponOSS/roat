# Changelog

Two tag streams ship from this repository:

- `vX.Y.Z` — the desktop app (deb, rpm, AppImage, MSI, setup.exe).
- `node-vX.Y.Z` — the relay node / hub binaries (`roat-linux-x64`, `roat-windows-x64.exe`).

Entries quote the tagged commit's subject; dates are tag dates. Later releases summarise earlier work, so a version can appear twice only when the tag landed on a commit whose subject was not a release note.

## Unreleased

- feat: scan contact/invite QR codes from an image, cross-platform installer (`57856b0`)
- merge of `fix/tauri-startup`: `tauri:dev` / `tauri:build` now run the CLI from the repository root, the only place `backend/tauri.conf.json` resolves (`8644adf`)
- monorepo: relay node/hub sources imported under `node/` with history, one cargo workspace, one `Cargo.lock`, single copy of each crate — see [docs/monorepo.md](docs/monorepo.md)
- feat: one `roat` command for every mode — `roat` / `roat app` (desktop), `roat web` (browser), `roat node` (relay), `roat hub` (directory); bare `--node` / `--hub` still accepted
- feat(install): Linux installer adds a `roat` launcher, a desktop entry, and an icon
- feat: `roat update` — update the installed AppImage in place; `--check` reports availability only, `--force` installs even when the release is not newer

## App

### 0.6.11 — 2026-12-20

- feat: v0.6.11 — one roat command for app, web, node, hub and update, with roat web, a resilient Linux launcher and an opt-in New UI

### 0.6.10 — 2026-12-12

- feat: v0.6.10 — fix spurious locked errors, inline video, rename racks to servers in code (wire unchanged)

### 0.6.9 — untagged, shipped inside 0.6.10

- feat: v0.6.9 — servers, not racks: Discord-style server/channel UI

### 0.6.8 — 2026-12-10

- fix: v0.6.8 — focus trap, keyboard paths for msg actions/resizer/switcher

### 0.6.7 — 2026-12-10

- fix: v0.6.7 — a11y labels, contrast, touch targets, update-check throttle

### 0.6.6 — 2026-12-10

- fix: v0.6.6 — draft-proof updater, Linux/Windows install fixes

### 0.6.5 — 2026-12-10

- refactor: v0.6.5 — simplify UI chrome

### 0.6.4 — 2026-12-08

- fix: v0.6.4 — hoist starredMsgs hook above early returns

### 0.6.3 — 2026-12-08

- fix: v0.6.3 — error boundary instead of silent black screen (diagnostic)

### 0.6.2 — 2026-12-08

- fix: v0.6.2 — disable WebKitGTK DMA-BUF renderer on Linux

### 0.6.1 — 2026-12-08

- fix(test): expire outbox backoff for queued channel invite

### 0.6.0 — 2026-12-07

- fix(test): use slice::from_ref in rack loopback (clippy cloned_ref_to_slice_refs)

### 0.5.2 — 2026-12-07

- fix: v0.5.2 — Windows GUI subsystem (no terminal flash) + CREATE_NO_WINDOW on spawned helpers

### 0.5.1 — 2026-12-07

- fix: v0.5.1 — dup command attr, updater download retry/timeout+gzip, Tenor→Klippy, fav GIFs, setup replay, pfp broadcast, rack invites

### 0.5.0 — 2026-12-07

- feat: v0.5.0 — group racks (groups as channels), font picker, PNG background, media link previews, light-mode fixes, button loading states

### 0.4.0 — 2026-12-07

- feat: v0.4.0 — quick switcher/search, drafts, seen-by, voice notes, pinned messages, theme codes, low-end mode, optimistic sending, button loading states

### 0.3.2 — 2026-12-07

- fix: v0.3.2 hotfix — automatic in-app updater (download platform build, install/replace, restart)

### 0.3.1 — 2026-12-07

- fix: compile errors in seen-by pic update and parallel poll result type

### 0.3.0 — 2026-12-07

- feat: v0.3.0 — mentions, friend requests, notifications, updates checker, generated 12x12 avatars, chat layouts, image/paste/scroll/read fixes

### 0.2.0 — 2026-12-07

- feat(ui): node status dots, frozen chats for dead relays, chats settings

### 0.1.0 — 2026-12-06

- fix(ci): run frontend build from frontend dir

## Relay node

### node-v0.1.0 — 2026-12-06

- feat: roat node and hub relay services (`fec75ff`)
- ci: release node binaries for Linux and Windows (`45426b1`)

### Untagged relay work

- sync: security-hardened relay core from TriponOSS/roat (`0ddd000`, 2026-12-07)
- feat: v0.2.0 — sync renamed server core from roat (rack-to-server in code, wire unchanged) (`335092e`, 2026-12-12) — next relay release should be tagged `node-v0.2.0`
- feat(node): daily auto-update via systemd timer (`d23f84a`, 2026-12-17)
- monorepo: `node/` imported from the archived `TriponOSS/roat-node` repository; release workflow retargeted at `node-v*` and the updater at the `roat-linux-x64` asset
