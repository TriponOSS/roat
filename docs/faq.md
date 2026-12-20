# FAQ

Short, factual answers about how roat works. For the security model in depth
see [security-model.md](security-model.md); to run a relay or hub see
[self-hosting/README.md](self-hosting/README.md).

## Do I need an account, phone number, or email?

No. There is no account database, no phone number, and no email. On first run
the app generates a 24-word recovery phrase on your device, and that phrase is
your identity. There is no password step and nothing is registered with a
server.

There is also **no recovery**. The phrase is the only key to your identity —
no reset, escrow, or admin recovery, by design. If you lose it, the identity is
gone. Write it down and keep it offline.

## Can a relay read my messages?

No. Messages are sealed end-to-end with xsro (X25519 + ML-KEM-1024 HPKE for
confidentiality, Ed25519 + ML-DSA-87 for sender authenticity) on your device,
and a relay only ever stores the opaque envelope. A relay cannot read, forge, or
link message contents, and poll/fetch/delete on a mailbox require the mailbox
owner's Ed25519 signature.

A relay operator does see **metadata**: connection timing and volume, connection
IPs, and hashed mailbox tokens. Hubs see only node registrations and heartbeats,
never users or messages. See [security-model.md](security-model.md).

## Do I need a hub?

No. Hubs are an optional directory layer that lists live relay nodes by signed
heartbeat, so clients can discover relays instead of hardcoding addresses.
Manual relay addresses keep working exactly as before. A hub stores no mailboxes
and never sees messages. If every hub is down, cached signed descriptors serve
until they expire and known nodes keep working.

## What ports does it use?

| Service | Default port |
|---|---|
| Relay node (`roat node`) | `4001` |
| Hub (`roat hub`) | `4002` |

Both default to listening on `0.0.0.0`; override with `ROAT_BIND`. A hub needs
its own reachable port, forwarded like the node port.

## How do I run a node or hub?

See [self-hosting/README.md](self-hosting/README.md) for the systemd, Docker,
and manual paths, and [../node/README.md](../node/README.md) for the
configuration reference. Both run from the same binary as the app:

```sh
roat node   # mailbox relay
roat hub    # directory, no mailboxes
```

## How are updates delivered?

**Desktop app.** The app checks GitHub Releases under Settings → Updates and can
download and install the latest build in place, then restart. It verifies the
release asset's SHA-256 digest before installing and refuses to update if the
digest is missing or wrong. On Linux this installs a `.deb`, `.rpm`, or
AppImage build; on Windows it runs the `setup.exe`/`.msi`. You can always
install a new release manually over the old one instead. On a Linux AppImage
install the same update is available from the command line: `roat update`
replaces the AppImage in place, and `roat update --check` only reports whether
one is available.

**Relay node / hub.** Installs made by `node/scripts/install-node.sh` get the
`roat-node-update.timer` systemd unit (daily, randomized). Each run resolves the
newest **published** `node-v*` release of this repository, downloads the
`roat-linux-x64` bare binary, smoke-tests it, swaps it in atomically (keeping
the previous binary as `roat.bak.<version>`), restarts the node, and rolls back
if the health check fails. Identical binaries are a no-op (SHA-256 compared).
App releases are never picked up: the updater only matches `node-v*` tags.

```sh
sudo roat-node-update.sh --check                     # report only
sudo systemctl disable --now roat-node-update.timer  # opt out
```

## What happens if a relay goes down?

Nothing breaks immediately:

- Undelivered messages stay in your **sealed outbox** and are retried with
  backoff until a relay accepts them.
- Your client registers its mailbox on every relay you have configured and
  polls all of them, so the other relays keep serving your mail.
- A dead node stops being advertised: a hub drops a descriptor once its
  heartbeat is stale (~90 seconds), and descriptors expire within 24 hours.

A relay that stays down means mail destined for it waits in the sender's outbox
until it returns or the relay list changes.

## Does it run on Windows and Linux?

Yes. Prebuilt releases cover:

| Platform | Installer |
|---|---|
| Linux x86_64 | `.deb`, `.rpm`, AppImage |
| Windows x64 | `.msi`, `.exe` setup |

Everything else runs from source.

## What about macOS and ARM?

No macOS or ARM builds are published yet. The installer scripts fail cleanly
rather than installing something broken:

- `scripts/install.sh` for the client exits with
  `no macOS build is published yet` on macOS and
  `no <arch> Linux build is published yet` on non-x86_64 Linux.
- `scripts/install.ps1` exits with `no arm64 Windows build is published yet`
  for non-x64 Windows clients.
- The relay node's systemd installer targets Linux; on macOS run
  `roat node` manually.

In every case, build from source: `cd frontend && npm install && npm run
tauri:build` for the app, `cargo build --release -p roat-backend` (or
`-p roat-node` for the slim relay) for the node.

## What should I back up?

- **Your 24-word recovery phrase.** This is your identity; there is no other
  way to restore it.
- **Your `*.key` files.** `device.key` on the client, and `node.key` /
  `hub.key` in a node or hub data directory. These identify a device, node, or
  hub — anyone holding one can impersonate that party. Back them up privately
  and never publish them.
- **Node/hub data directories** if you self-host. Copying the data directory to
  a new host and serving the same address moves the node or hub; on a node the
  directory also holds `node.key`, so treat it as a secret.

Losing a `node.key` or `hub.key` means the party gets a new ID; losing the
recovery phrase means the identity itself is unrecoverable.
