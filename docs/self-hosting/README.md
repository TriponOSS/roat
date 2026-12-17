# Self-hosting a roat node

A roat **node** is a mailbox relay. It stores sealed xsro envelopes per user mailbox and hands them to the owner on authenticated poll. It has **no message keys**: it cannot read, forge, or decrypt anything. A roat **hub** is an optional directory that helps clients discover nodes. Anyone can run either on a cheap VPS, a home server, or a container.

A hub is a directory service only: it stores signed node descriptors, checks liveness by heartbeat, and hands the list to clients. It stores no mailboxes and never learns user→node mappings — clients place mail by hashing the recipient ID over the verified directory (`crates/roat-core/src/hub.rs:2`). No hub is required; manual relay lists keep working exactly as before.

## What you need

- A Linux box (same CPU arch for a prebuilt binary, any arch if you build)
- One reachable TCP port (default `4001` for a node, `4002` for a hub)
- ~50 MB RAM idle, negligible CPU; disk grows with undelivered mail (capped per mailbox by the relay itself — `crates/roat-core/src/relay.rs:15`)

## Guides

| Guide | Use when |
|---|---|
| [systemd](systemd.md) | A Linux VPS or host with systemd. Recommended path. |
| [Docker](docker.md) | You want a reproducible container and already run Docker. |
| [Containers](containers.md) | A container platform without systemd (e.g. Altare), or a manual run. |
| [Auto-update](auto-update.md) | The daily updater installed by the systemd path, and its opt-out. |

## Quick path: systemd VPS (recommended)

Build the binary anywhere (the build machine can differ from the host):

```sh
cargo build --release -p roat-node
sudo node/scripts/install-node.sh ./target/release/roat
```

That installs `/usr/local/bin/roat`, a `roat` system user, data in `/var/lib/roat-node`, a hardened systemd unit (checked-in copy `node/deploy/roat-node.service`), and opens the firewall if `ufw` is present. See [systemd.md](systemd.md) for the full path, logs, upgrade, and uninstall.

## Quick path: Docker

```sh
cd node && docker compose up -d --build
docker logs -f roat-node
```

Data persists in the `roat-node-data` volume. The image runs the same binary with `--node` as an unprivileged user. See [docker.md](docker.md).

## Quick path: container without systemd (e.g. Altare)

Containers still work, but two things are on you:

1. **Process supervision.** `node/scripts/install-node.sh` detects the lack of systemd and starts `node/scripts/run-node.sh` (a restart watchdog) detached instead. That process does not survive a container restart; re-run the installer or your platform's start command after restart.
2. **Port forwarding.** Most sandbox/container providers forward only allocated ports to the internet. The relay listening on `0.0.0.0:4001` inside the container is not enough: add a TCP forward for port `4001` in the provider panel (e.g. Altare allocates ports next to the SSH port). Until then the node is reachable only from inside the box.

Our test node runs this way on Altare (see [Containers](containers.md)).

## Configure clients

In the roat app: **Settings → Relay nodes**, enter `<host>:<port>` (comma separated for several). Or write `nodes.json`, e.g. `~/.config/app.roat.messenger/nodes.json`:

```json
["203.0.113.7:4001"]
```

Environment variable `ROAT_NODES=203.0.113.7:4001` takes precedence.

Clients register their mailbox with each configured relay on unlock and poll every few seconds. A relay that is down does not break the app: messages queue in the sealed outbox and retry.

## Environment variables

Node (`--node`; `node/src/main.rs:19`):

| Variable | Default | Purpose |
|---|---|---|
| `ROAT_BIND` | `0.0.0.0:4001` | Listen address |
| `ROAT_NODE_DIR` | `/var/lib/roat-node` | Mailboxes, registry, node identity key |
| `ROAT_HUBS` | — | Comma separated `addr@fingerprint` hubs to register with |
| `ROAT_NODE_ADDR` | bind address (`127.0.0.1:4001` when bound to `0.0.0.0`) | Advertised address clients dial (set behind NAT/proxies) |
| `ROAT_NODE_CAPACITY` | `1000` | Advertised mailbox slots |
| `ROAT_REGION` | — | Free-form region label shown in directories |

Hub (`--hub`; `node/src/main.rs:7`):

| Variable | Default | Purpose |
|---|---|---|
| `ROAT_BIND` | `0.0.0.0:4002` | Listen address |
| `ROAT_HUB_DIR` | `/var/lib/roat-hub` | Registry + hub identity key |

Clients only:

| Variable | Default | Purpose |
|---|---|---|
| `ROAT_NODES` | — | Relay list override (comma separated `host:port`) |

The binary itself falls back to relative `roat-node-data` / `roat-hub-data` directories when the `*_DIR` variables are unset; the installers and systemd units set the `/var/lib` paths above.

## Data, backup, migration

`/var/lib/roat-node` contains `registry.json` (mailbox token → signer pubkey, `crates/roat-core/src/relay.rs:109`) and `mailboxes/*.jsonl` (sealed envelopes, `crates/roat-core/src/relay.rs:116`). Back it up as-is. Deleting `registry.json` only forces clients to re-register; deleting mailboxes loses undelivered mail (senders retry from their outbox, but pure mailbox loss means resend). Moving a node = copy the data dir to the new host, serve the same address, done.

A hub's `/var/lib/roat-hub` holds `hub-registry.json` (`crates/roat-core/src/hub.rs:160`).

Exception: in hub-registration mode the node dir also holds `node.key` (0600) — the node's raw signing key; a hub dir holds `hub.key`. Treat these as secrets: back them up privately and never publish the directory. Anyone holding a key can impersonate that node/hub, and losing it means a new node/hub ID.

## Updating

Rebuild the binary, re-run `node/scripts/install-node.sh` (systemd) or rebuild the container (`cd node && docker compose up -d --build`). Mailbox files are unchanged; the new binary reads them. The systemd path also installs a daily auto-updater — see [auto-update.md](auto-update.md).

## Hub setup (directory, optional)

Run a hub alongside a node (same binary, different port):

```sh
ROAT_BIND=0.0.0.0:4002 ROAT_HUB_DIR=/var/lib/roat-hub roat --hub
# prints: roat-hub listening on ... hub_id=<fingerprint>
```

Or with systemd: `sudo node/scripts/install-hub.sh ./target/release/roat`, which generates `roat-hub.service` (port `4002`, data in `/var/lib/roat-hub`). Or copy the checked-in `node/deploy/roat-hub.service` to `/etc/systemd/system/`, adjust `User=`/dirs, and `systemctl enable --now roat-hub`. See [systemd.md](systemd.md).

The hub needs its own reachable port (forward it like the node port).

Tell a node to register with hubs (registers once, then 30s heartbeat):

```sh
ROAT_HUBS="hub.example:4002@<hub fingerprint>" \
ROAT_NODE_ADDR="203.0.113.7:26171" \
ROAT_NODE_DIR=/var/lib/roat-node \
roat --node
```

The fingerprint is the hub's Ed25519 pubkey (`hub_id` in its log). Nodes verify hub acks against it; descriptors themselves are signed by each node, so a rogue hub cannot forge node entries. Clients add a hub under **Settings → Network → Hubs** (same `addr@fingerprint` format) and the app merges discovered nodes with manually configured relays.

Ship-of-theseus note: a hub is a discovery seed, not a default traffic path — when every hub is down, cached signed descriptors serve until expiry (24h, `crates/roat-core/src/hub.rs:18`) and known nodes keep working.

## Current test node

Hosted on Altare (Amsterdam) for testing, deployed by hand with the watchdog script. Allocated external port: `26171` (`nl-ams03.altare.global:26171`), relay binds `0.0.0.0:26171` inside. The allocation forwarding must be applied by the panel (it applies on server start); if the external port refuses connections, restart the server from the Altare panel with the watchdog command in [containers.md](containers.md) as its start command. Internally (same box) it passes the live DM/group test.
