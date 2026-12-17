# Getting started

Install the roat app, create an identity, and send a first message. Everything here runs on your machine: there is no signup, no server account, and no password.

## 1. Install the app

**Prebuilt** — download the Windows or Linux build from the [releases page](https://github.com/TriponOSS/roat/releases) (`.msi` / `setup.exe` for Windows, `.deb` / `.rpm` / AppImage for Linux), or use the installers in this repository:

```sh
./scripts/install.sh client            # Linux / macOS, interactive
./scripts/install.ps1 client           # Windows PowerShell
```

**From source** — needs Rust 1.87+, Node.js 22+, and on Linux the Tauri prerequisites (`webkit2gtk-4.1`, `gtk3`, `libsoup3`, `librsvg`, `patchelf`):

```sh
git clone https://github.com/TriponOSS/roat.git
cd roat/frontend
npm install
npm run tauri:dev
```

The `tauri:dev` / `tauri:build` scripts run the Tauri CLI from the repository root, because that is the only place `backend/tauri.conf.json` resolves. See [docs/development/frontend.md](development/frontend.md).

## 2. Create your identity

First launch offers **Create my identity**. The app generates a 24-word recovery phrase on your device; that phrase *is* your account — it derives your ID and all your keys.

Write the words down and keep them offline. There is no password reset, no email recovery, and no escrow: anyone who has the phrase is you, anywhere, and losing it loses the identity.

## 3. Set a relay

Messages are delivered through relay nodes that hold sealed mailboxes. A freshly created identity can send nothing until it has at least one relay.

**Settings → Network → Relays** — add a node address as `host:port` (a relay someone shared with you, or [one you run yourself](self-hosting/README.md)).

**Settings → Network → Hubs** — optionally add a hub as `addr@fingerprint`, and the app discovers live nodes from the directory automatically. Hubs list nodes; they never see messages.

## 4. Add a contact

Your contact shares their card from their app (a QR code or a pasted string). You paste it under **Add a person**, then compare and pin their fingerprint. Pinning is the trust step: it binds their identity to the key you will seal messages to.

## 5. Send a message

Type and send. Messages queue in your outbox until a relay accepts them, then show delivery state:

| State | Meaning |
| --- | --- |
| Sent ✓ | your relay stored the sealed envelope in the recipient's mailbox |
| Delivered ✓✓ | the recipient's device fetched it |
| Read ✓✓ (green) | the recipient opened the chat |

## Where your data lives

| File | What it is |
| --- | --- |
| `state.sealed` | contacts, chats, keys — encrypted with the key derived from your phrase (plus an on-device key) |
| `device.key` | the on-device key that unlocks `state.sealed` without re-typing the phrase (`0600`) |

Back up the phrase; that is the only thing that can rebuild the rest. Delete `device.key` (or use **Settings → Security → Require recovery phrase on next launch**) to force a phrase unlock. **Forget account** on the lock screens deletes only this device's copy.

## Next steps

- [Run a relay node or hub](self-hosting/README.md)
- [Security model](security-model.md) — what relay operators, hubs, and observers can and cannot see
- [Architecture](architecture.md) and [protocol](protocol.md)
- [FAQ](faq.md)
