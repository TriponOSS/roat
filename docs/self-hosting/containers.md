# Containers without systemd

Some container platforms (e.g. Altare, PID 1 = `tini`) have no systemd. The roat node still runs there; two things become your responsibility.

## Watchdog supervision

`node/scripts/run-node.sh` is a small launcher that keeps the relay alive:

```sh
BIN="${ROAT_BIN:-/usr/local/bin/roat}"
ROAT_BIND="${ROAT_BIND:-0.0.0.0:4001}"
ROAT_NODE_DIR="${ROAT_NODE_DIR:-/var/lib/roat-node}"
```

It creates the data dir, starts `"$BIN" --node`, and restarts it 2 seconds after any exit, forever.

On a host without systemd, `node/scripts/install-node.sh` installs it as `/usr/local/bin/roat-node-watchdog.sh` and starts that detached (dropping to the `roat` user with `runuser` when invoked as root). **This process does not survive a container restart** — re-run the installer, or point your platform's start command at the watchdog script.

## Port forwarding

Most sandbox/container providers forward only allocated ports to the internet. The relay listening on `0.0.0.0:4001` inside the container is not enough: add a TCP forward for the port in the provider panel (e.g. Altare allocates ports next to the SSH port). Until you do, the node is reachable only from inside the box. Use the allocated external port as the bind/forwarded port.

## Manual run

You can always run the binary directly, without the installer:

```sh
# node (mailbox relay)
ROAT_BIND=0.0.0.0:4001 ROAT_NODE_DIR=/var/lib/roat-node roat --node

# hub (directory)
ROAT_BIND=0.0.0.0:4002 ROAT_HUB_DIR=/var/lib/roat-hub roat --hub
```

Add hub registration to a node run:

```sh
ROAT_HUBS="hub.example:4002@<fingerprint>" ROAT_NODE_ADDR=203.0.113.7:4001 \
  ROAT_NODE_DIR=/var/lib/roat-node roat --node
```

## Test-node example (Altare)

The project test node binds the allocated port under the watchdog:

```sh
ROAT_BIND=0.0.0.0:26171 ROAT_NODE_DIR=/var/lib/roat-node \
  /usr/local/bin/roat-node-watchdog.sh
```

If the provider offers a start command, point it at that. Clients use `nl-ams03.altare.global:26171` as the relay address. The allocation forwarding is applied by the panel on server start; if the external port refuses connections, restart the server with the command above as its start command.
