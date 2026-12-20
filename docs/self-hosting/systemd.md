# systemd install

Install a roat node or hub as a hardened systemd service on a Linux VPS. This is the recommended self-hosting path.

## Build

Build the binary on this machine or any same-arch box:

```sh
cargo build --release -p roat-node     # binary: target/release/roat
```

The desktop app package builds the same binary as `roat-backend`; either works with `roat node` / `roat hub`:

```sh
cargo build --release -p roat-backend  # binary: target/release/roat-backend (needs webkit2gtk-4.1 dev libs)
```

## Install a node

```sh
sudo node/scripts/install-node.sh ./target/release/roat
```

Optional second argument sets the bind address (default `0.0.0.0:4001`):

```sh
sudo node/scripts/install-node.sh ./target/release/roat 0.0.0.0:4001
```

With no argument the installer looks for `./target/release/roat-backend`, then `./dist/roat`.

The installer (`node/scripts/install-node.sh`):

- installs the binary to `/usr/local/bin/roat` (mode `0755`)
- creates a system user `roat` (`useradd -r -m -d <data dir>`)
- creates the data dir (default `/var/lib/roat-node`) owned by `roat`
- allows the bind port through `ufw` if `ufw` is installed (`ufw allow <port>/tcp`)
- writes a hardened unit to `/etc/systemd/system/roat-node.service` and runs `systemctl enable --now roat-node`
- installs the watchdog to `/usr/local/bin/roat-node-watchdog.sh` and the updater to `/usr/local/bin/roat-node-update.sh`, plus the `roat-node-update.service`/`.timer` units (see [auto-update.md](auto-update.md))

The generated unit (`node/deploy/roat-node.service` is the checked-in copy) runs `User=roat`, `ExecStart=/usr/local/bin/roat --node`, `Restart=always`, `MemoryMax=512M`, `CPUQuota=80%`, and `ProtectSystem=strict` with `ReadWritePaths=<data dir>`.

BIND and DATA_DIR are validated before use: the bind must be `host:port` with a port in 1–65535, and the data dir an absolute path of `[A-Za-z0-9._/-]` only (no `..`).

## Install a hub

```sh
sudo node/scripts/install-hub.sh ./target/release/roat
```

Defaults to bind `0.0.0.0:4002` and data `/var/lib/roat-hub`. It installs the same `/usr/local/bin/roat` and `roat` user, writes `/etc/systemd/system/roat-hub.service` (`ExecStart=/usr/local/bin/roat --hub`), enables it, and prints the hub fingerprint (`hub_id=...`) from `/var/log/roat-hub.log`.

## Environment overrides

The installers read these before falling back to defaults:

| Variable | Script default | Purpose |
|---|---|---|
| `ROAT_BIND` | `0.0.0.0:4001` (node), `0.0.0.0:4002` (hub) | Listen address |
| `ROAT_NODE_DIR` | `/var/lib/roat-node` | Node data dir (`install-node.sh`) |
| `ROAT_HUB_DIR` | `/var/lib/roat-hub` | Hub data dir (`install-hub.sh`) |

Runtime variables (`ROAT_HUBS`, `ROAT_NODE_ADDR`, `ROAT_NODE_CAPACITY`, `ROAT_REGION`) are documented in [README.md](README.md); add them to the unit's `Environment=` lines or a drop-in:

```sh
sudo systemctl edit roat-node
```

```ini
[Service]
Environment=ROAT_HUBS=hub.example:4002@<fingerprint>
Environment=ROAT_NODE_ADDR=203.0.113.7:4001
```

## Verify

```sh
systemctl status roat-node
journalctl -u roat-node -f
nc -vz <your-public-ip> 4001
```

## Logs

Follow the node or hub log:

```sh
journalctl -u roat-node -f
journalctl -u roat-hub -f
```

## Upgrade

Rebuild, then re-run the installer with the new binary:

```sh
cargo build --release -p roat-node
sudo node/scripts/install-node.sh ./target/release/roat
```

The installer overwrites the binary, re-applies the unit, and restarts the service. Data and mailbox files are untouched. The systemd path also installs a daily auto-updater — see [auto-update.md](auto-update.md).

## Uninstall

```sh
sudo systemctl disable --now roat-node roat-node-update.timer
sudo rm /etc/systemd/system/roat-node.service /etc/systemd/system/roat-node-update.service /etc/systemd/system/roat-node-update.timer
sudo systemctl daemon-reload
sudo rm /usr/local/bin/roat /usr/local/bin/roat-node-watchdog.sh /usr/local/bin/roat-node-update.sh
sudo userdel roat
sudo rm -rf /var/lib/roat-node
```

Remove `/var/lib/roat-node` only if you intend to drop the mailbox data and, in hub-registration mode, the `node.key` identity (see [README.md](README.md)).

## Non-systemd hosts

If no systemd is detected, the installer starts the watchdog `node/scripts/run-node.sh` detached instead of writing a unit; it does not survive a container restart. See [containers.md](containers.md).
