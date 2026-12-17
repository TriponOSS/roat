# roat relay node / hub image: builds the slim relay binary (`-p roat-node`),
# which links only roat-core + tokio — no webkit/GTK, no frontend build.
#
# Build from the repository root (the cargo workspace root):
#   docker build -f node/Dockerfile -t roat-node:latest .
# or `docker compose up -d --build` from node/.

FROM rust:1.87-bookworm AS builder
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p roat-node && cp target/release/roat /usr/local/bin/roat

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y -qq --no-install-recommends \
      ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd -m -d /var/lib/roat-node -u 10001 roat \
 && mkdir -p /var/lib/roat-node && chown roat:roat /var/lib/roat-node
COPY --from=builder /usr/local/bin/roat /usr/local/bin/roat
USER roat
ENV ROAT_BIND=0.0.0.0:4001 ROAT_NODE_DIR=/var/lib/roat-node
VOLUME ["/var/lib/roat-node"]
EXPOSE 4001
# TCP liveness probe (no curl/wget in the slim image): bash /dev/tcp connect.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD-SHELL timeout 2 bash -c '</dev/tcp/127.0.0.1/4001' || exit 1
ENTRYPOINT ["/usr/local/bin/roat", "--node"]
