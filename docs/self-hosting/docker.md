# Docker

Run a roat node from the image defined by `node/Dockerfile` and `node/docker-compose.yml`.

## Run

From the repo root:

```sh
cd node && docker compose up -d --build
docker logs -f roat-node
```

The compose file builds `node/Dockerfile` with the repository root as context (`context: ..`, `dockerfile: node/Dockerfile` — the Dockerfile needs the workspace to build the `roat-node` package), tags the image `roat-node:latest`, names the container `roat-node`, and starts it with `restart: unless-stopped`.

Building without compose, from the repository root:

```sh
docker build -f node/Dockerfile -t roat-node:latest .
```

## What the image builds and runs

`node/Dockerfile` is a two-stage build:

1. `rust:1.87-bookworm` copies the workspace (`COPY . .`, filtered by `.dockerignore`) and runs `cargo build --release --locked -p roat-node`, then copies `target/release/roat` to `/usr/local/bin/roat`. The relay links only `roat-core` + `tokio`, so the image needs no webkit/GTK build dependencies and no frontend build.
2. `debian:bookworm-slim` installs `ca-certificates`, creates `roat` (uid `10001`, home/data `/var/lib/roat-node`), copies the binary, sets `ROAT_BIND=0.0.0.0:4001` and `ROAT_NODE_DIR=/var/lib/roat-node`, declares `VOLUME ["/var/lib/roat-node"]`, exposes `4001`, and runs `ENTRYPOINT ["/usr/local/bin/roat", "--node"]` as `USER roat`.

The container is deliberately hardened by `node/docker-compose.yml`:

| Setting | Value | Effect |
|---|---|---|
| `mem_limit` | `512m` | Memory cap |
| `pids_limit` | `128` | Process cap |
| `read_only` | `true` | Read-only root filesystem |
| `cap_drop` | `ALL` | Drop all Linux capabilities |
| `security_opt` | `no-new-privileges:true` | No privilege escalation |
| `tmpfs` | `/tmp` | Writable scratch only in `/tmp` |
| `volumes` | `roat-node-data:/var/lib/roat-node` | Persistent data |

The image ships a TCP healthcheck (no `curl`/`wget` in the slim image): a `bash /dev/tcp/127.0.0.1/4001` connect, every 30s, 3 retries.

## Data

Mailboxes and the registry live in the `roat-node-data` volume mounted at `/var/lib/roat-node` — `registry.json` and `mailboxes/*.jsonl` (see [README.md](README.md)).

## Add a hub service

The image entrypoint is fixed to `--node`, so run a hub by overriding the entrypoint. Add a service to `node/docker-compose.yml`:

```yaml
services:
  roat-hub:
    build:
      context: ..
      dockerfile: node/Dockerfile
    image: roat-node:latest
    container_name: roat-hub
    restart: unless-stopped
    entrypoint: ["/usr/local/bin/roat", "--hub"]
    ports:
      - "4002:4002"
    environment:
      ROAT_BIND: "0.0.0.0:4002"
      ROAT_HUB_DIR: "/var/lib/roat-hub"
    volumes:
      - roat-hub-data:/var/lib/roat-hub

volumes:
  roat-hub-data:
```

Recreate:

```sh
cd node && docker compose up -d
docker logs roat-hub   # note the hub_id= fingerprint
```

Then set `ROAT_HUBS` on the node service to `your-host:4002@<hub_id>` and recreate it, or add the same `addr@fingerprint` under **Settings → Network → Hubs** in the app.

## Update

Rebuild and recreate:

```sh
git pull && cd node && docker compose up -d --build
```

Alternatively run the updater on the host with the restart left to Docker:

```sh
ROAT_SKIP_RESTART=1 sudo node/scripts/update-node.sh
cd node && docker compose up -d
```

The daily systemd timer is not available inside a container — see [auto-update.md](auto-update.md).

## Backup

The data is a single volume; copy it while the container is stopped or use a helper container:

```sh
docker run --rm -v roat-node-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/roat-node-data.tgz -C /data .
```

Restore by extracting back into the volume. If hub registration is enabled, the volume also holds `node.key` (0600) — back it up privately (see [README.md](README.md)).
