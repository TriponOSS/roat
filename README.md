<div align="center">

<img src="assets/readme/hero.png" alt="roat — a decentralized messenger with no accounts and no central server. Seed-phrase identity, messages sealed end-to-end, relays that can't read your mail." width="100%" />

[![Release](https://img.shields.io/github/v/tag/TriponOSS/roat?label=release&color=3dd68c)](https://github.com/TriponOSS/roat/releases) ![Rust](https://img.shields.io/badge/rust-1.87%2B-orange) ![Tauri](https://img.shields.io/badge/tauri-v2-blue) ![License](https://img.shields.io/badge/license-MIT-green)

**[Download](https://github.com/TriponOSS/roat/releases)** · [Why roat](#why-roat) · [Features](#features) · [Quick start](#quick-start) · [Security model](#security-model--read-this)

</div>

---

## What is roat?

roat is a peer-to-peer messenger for people and groups. There is no account database, no phone number, no central message server. Your identity is generated on your device from a 24-word recovery phrase, and everything else — contacts, chats, keys — is stored encrypted on that device.

Messages travel through volunteer **relay nodes** that keep sealed mailboxes. A relay can store and forward envelopes, but it cannot read them, forge senders, or link a message to its contents. **Hubs** are an optional directory layer: they list live relay nodes by signed heartbeat so clients can discover relays without hardcoding addresses. Hubs never see messages.

<div align="center"><img src="assets/readme/architecture.png" alt="You seal a message on your device, a relay mailbox stores the opaque envelope, and your friend unseals it on theirs. A hub only lists live relays by signed heartbeat." width="100%" /></div>

## Why roat

|  | Big-platform messengers | roat |
| --- | --- | --- |
| **Account** | Email or phone number, stored in their database | None — your identity is a 24-word seed phrase generated on your device |
| **Servers** | Company-run; one party controls (and can cut off) the network | Volunteer relay nodes — anyone can run one, including you |
| **Who can read your messages** | The platform's servers hold and process them | Nobody in between — messages are sealed on your device and only unsealed on the recipient's |
| **Recovery** | Password reset via email/SMS | Phrase only. Lose it and the identity is gone — no reset, no escrow, by design |
| **Source** | Closed | MIT, self-hostable: the same binary is the app, a relay node, or a hub |

## Features

- **Sealed by xsro** — hybrid post-quantum envelope: X25519 + ML-KEM-1024 HPKE for confidentiality, Ed25519 + ML-DSA-87 signatures for sender authenticity. Secure if either component holds.
- **Seed-only identity** — a 24-word phrase generated automatically at signup is the only secret. No password, email, or phone. The same phrase restores your identity (and user ID) on any device.
- **Persistent login** — after unlocking once with your phrase, the state key is also wrapped by an on-device key, so the app reopens without re-typing anything. Deleting `device.key` forces phrase unlock again.
- **Users + groups + servers** — 1:1 DMs, group DMs with signed membership descriptors and revision history, sealed invites, and Discord-style **servers**: named communities (owner, member list, picture/description) that organize group chats as **channels** with categories and a default channel. Standalone groups stay group DMs; a group inside a server is a channel.
- **Messenger basics, done sealed** — replies/quotes, reactions, edit, delete-for-everyone, forward, typing indicators, read receipts (Sent ✓ / Delivered ✓✓ / Read green ✓✓), file attachments up to 1 MiB, in-chat search.
- **Offline delivery** — outbox retries with backoff; mailboxes on relay nodes hold sealed envelopes until recipients poll.
- **Optional app lock** — PIN lock screen with inactivity auto-lock, set from Settings. Forget-account on lock screens deletes only the local copy.
- **Self-hostable** — the same binary runs as the desktop app, a relay node, or a hub: `roat`, `roat --node`, `roat --hub`. Deployment-only source lives in [TriponOSS/roat-node](https://github.com/TriponOSS/roat-node).

## Quick start

Grab a prebuilt Windows or Linux build from [GitHub Releases](https://github.com/TriponOSS/roat/releases), or build from source:

Prerequisites: Rust (1.87+), Node.js 22+, and on Linux the Tauri prerequisites (`webkit2gtk-4.1`, `gtk3`, `libsoup3`, `librsvg`, `patchelf`).

```sh
git clone https://github.com/TriponOSS/roat.git
cd roat/frontend
npm install
npm run tauri:dev
```

First run:

1. **Create my identity** — a 24-word phrase is generated for you. Write it down; it is the only key to your account. There is no password step.
2. **Add a person** — they share their contact card (from their app), you paste it and pin their fingerprint.
3. **Set a relay** — Settings → Network: add a relay node address (`host:port`), or add a Hub (`addr@fingerprint`) and let the app discover nodes.
4. **Say hello** — messages queue in your outbox until a relay accepts them, then show Sent → Delivered → Read as your contact polls their mailbox.

## Run a node or hub

See [HOSTING.md](HOSTING.md) for systemd/Docker/container deployment, and the slim deployment repo: [TriponOSS/roat-node](https://github.com/TriponOSS/roat-node).

```sh
# mailbox relay
ROAT_BIND=0.0.0.0:4001 ROAT_NODE_DIR=/var/lib/roat-node roat --node

# directory hub (no mailboxes)
ROAT_BIND=0.0.0.0:4002 ROAT_HUB_DIR=/var/lib/roat-hub roat --hub
```

## Security model — read this

roat protects content strongly and metadata weakly. Be clear-eyed about both:

- **Content:** sealed with xsro on your device. Relays and hubs cannot read or forge messages.
- **No forward secrecy (yet):** xsro envelopes have no ratchet. Anyone who later obtains a recipient private key can decrypt recorded envelopes for that key. This is a known, documented limitation of the current envelope — account recovery is deliberately traded against it.
- **Metadata:** relay operators see timing, sizes, connection IPs, and hashed mailbox tokens. Hubs see node registrations and heartbeats, never users or messages. A global observer correlating timing across relays can still link flows.
- **Device key tradeoff:** auto-unlock stores a device key next to your sealed state (file permissions `0600`). Anyone with live access to your unlocked user account on that machine can open roat. Delete `device.key` (or use Settings → Security → "Require recovery phrase on next launch") to force phrase unlock.
- **Phrase = identity:** anyone with your 24 words *is* you, anywhere, forever. There is no reset, escrow, or admin recovery — by design.
- **Transport:** relay links are plaintext TCP by default and intended for trusted/LAN/VPN paths today. Public deployments should sit behind TLS/VPN until encrypted transport lands.

## Project layout

```
frontend/          React + TypeScript + Tailwind UI (Telegram-style, Hugeicons)
backend/           Tauri 2 app binary (also --node / --hub modes)
crates/xsro-rs/    xsro v3 envelope crypto (Rust port, wire-compatible with the TS reference)
crates/roat-core/  identity, sealed state, engine, relay server, hub server+client
deploy/            systemd units for node and hub
scripts/           install-node.sh, run-node.sh watchdog
fixtures/          TS interop test vectors
```

## Testing

```sh
cargo test --workspace
# three-bot end-to-end against a running relay:
ROAT_LIVE_ADDR=127.0.0.1:4001 cargo run --release -p roat-core --example multi_bot
```

The workspace tests cover xsro TS↔Rust interop, sealed-state modes (seed/device/lock persistence), hub register/heartbeat/list with tamper rejection, and full DM/group lifecycles over a real relay socket.

## License

MIT — see [LICENSE](LICENSE).

<div align="center"><sub>Interface designed with LavUIX</sub></div>
