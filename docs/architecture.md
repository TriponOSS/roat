# Architecture

roat is an end-to-end-encrypted messenger built from three cooperating pieces: a desktop client, mailbox relay **nodes**, and directory **hubs**. Message contents are sealed with the [XSRO v3 envelope](protocol.md); nodes and hubs only ever handle opaque sealed bytes and signed metadata.

The same `crates/roat-core` and `crates/xsro-rs` crates back every binary. The desktop app (`backend/`, crate `roat-backend`) exposes a Tauri backend plus the React UI (`frontend/`); the slim relay binary (`pkg roat-node`, binary `roat`) ships the node and hub modes without GUI dependencies. Both binaries honor the same command line: `roat app`, `roat web`, `roat node`, and `roat hub`.

## Components

| Component | Source | Job |
|---|---|---|
| Desktop client | `backend/src/lib.rs`, `frontend/` | Owns the identity, seals/opens envelopes, drives the outbox and poll loop, holds all local state. |
| Relay node (mailbox) | `crates/roat-core/src/relay.rs` | Stores sealed envelopes per mailbox, serves them to the owner on authenticated poll, deletes on instruction. |
| Hub (directory) | `crates/roat-core/src/hub.rs` | Stores signed node descriptors, liveness-checks them by heartbeat, hands the list to clients. No mailboxes. |
| Shared core | `crates/roat-core/{engine,proto,state,identity}.rs` | Protocol types, relay/hub servers, client engine, sealed-state format. |
| Crypto layer | `crates/xsro-rs/src/lib.rs` | XSRO v3 seal/open, hybrid HPKE, dual signatures. |

The node listens on `0.0.0.0:4001` and the hub on `0.0.0.0:4002` by default (`backend/src/main.rs:18`, `backend/src/main.rs:6`). Message traffic never flows through a hub.

```mermaid
flowchart LR
  subgraph device["Desktop client"]
    UI["React UI"]
    BE["Tauri backend / roat-core Core"]
    SEAL[("state.sealed")]
    DK[("device.key")]
  end

  NODE["Relay node (mailbox)<br/>registry.json + mailboxes/*.jsonl"]
  HUB["Hub (directory)<br/>hub-registry.json"]

  BE -- "deposit / poll / delete<br/>sealed envelopes" --> NODE
  NODE -- "signed register, then 30s heartbeat" --> HUB
  BE -- "fetch directory" --> HUB
  HUB -. "hub-signed node descriptors" .-> BE
```

## What each piece stores

**Client.** All durable state is one `AppState` structure sealed into a single file, `state.sealed` (`crates/roat-core/src/state.rs:306`, `backend/src/lib.rs:50`). It holds the identity entropy, display name, contacts, groups, servers, per-conversation history, the outbox, drafts, friend requests, and the optional PIN hash (`crates/roat-core/src/state.rs:306-345`). A separate 32-byte file, `device.key`, wraps the state key on this device (`backend/src/lib.rs:55`, `backend/src/lib.rs:76`). Relay addresses come from config (`nodes.json`, `resolved-nodes.json`) or `ROAT_NODES` (`crates/roat-core/src/proto.rs:154`); discovered nodes are written back to `resolved-nodes.json` (`backend/src/lib.rs:484`).

**Node.** A `RelayState` directory holds `registry.json` (mailbox token → signer Ed25519 public key) and one `mailboxes/<token>.jsonl` file per mailbox, each line a sealed `StoredMsg` (`crates/roat-core/src/relay.rs:96-116`). In hub-registration mode the node data dir also holds `node.key`, its raw Ed25519 identity seed (`backend/src/main.rs:33`).

**Hub.** `hub-registry.json` holds each node's `DescriptorRecord` and its `last_seen_ms` (`crates/roat-core/src/hub.rs:159-160`). The hub's own Ed25519 identity seed lives in `hub.key` (`crates/roat-core/src/hub.rs:429`).

## Identity from a 24-word phrase

The recovery phrase is a BIP39 mnemonic over 32 bytes of entropy (24 words); `generate_phrase_only` mints just the phrase, and `from_entropy` derives the keys (`crates/roat-core/src/identity.rs:160-179`). From the entropy, four independent seeds are expanded with HKDF-SHA256: X25519 recipient, ML-KEM-1024 decapsulation, Ed25519 signer, and ML-DSA-87 signer (`crates/roat-core/src/identity.rs:124-135`). Two public identifiers are derived:

- **userid** — `roat1…`, a base32 hash of the signer and recipient public keys with a 2-byte checksum (`crates/roat-core/src/identity.rs:80-88`). This is the contact-card identity.
- **mailbox token** — `hex(sha256("roat-mailbox-v1" || signer_userid))`, where `signer_userid` hashes only the signer keys so the relay can verify it from public keys alone (`crates/roat-core/src/identity.rs:96-116`).

## On-device key and contact storage

Contacts, chats, and group/server descriptors live inside the sealed `AppState`: `contacts`, `groups`, `servers`, and `history` maps (`crates/roat-core/src/state.rs:306-345`). The identity itself is stored as `identity_entropy_b64` inside that same sealed blob (`crates/roat-core/src/state.rs:309`); no private key material is written unwrapped. `state.sealed` is XChaCha20-Poly1305 over the serialized state: a v1 file is keyed directly by the phrase (Argon2id) and a v2 file wraps a random state key with both the phrase-derived key and `device.key` (`crates/roat-core/src/state.rs:434-443`, `crates/roat-core/src/state.rs:607-617`, `crates/roat-core/src/state.rs:664-691`). See [security-model.md](security-model.md) for what must be backed up.

## Message lifecycle: Sent, Delivered, Read

Sending seals the payload into an `EnvelopeV3` and pushes an `OutboxEntry` (id, recipient, envelope, attempts, next retry) (`crates/roat-core/src/state.rs:153`). Delivery is attempted immediately; on `OkDeposit` the entry leaves the outbox and the history row is marked **sent** (`crates/roat-core/src/engine.rs:306-321`). Failures set an exponential backoff (8s · 2^attempts, capped 15 min, plus id-derived jitter) and the poll loop retries (`crates/roat-core/src/engine.rs:15-23`, `crates/roat-core/src/engine.rs:460-476`).

On the receiving side, a decrypted `dm`/`file` message is written to history and an `ack` is sent back; the sender marks the row **delivered** when that `ack` arrives (`crates/roat-core/src/engine.rs:903-927`). When the recipient reads the conversation, `mark_read` sends a `receipt`, and the sender sets **read** plus a `read_by` entry (`crates/roat-core/src/engine.rs:2347-2370`, `crates/roat-core/src/engine.rs:936-941`).

## Discovery and mailbox placement

A node builds a signed descriptor (addresses, type, capacity, region, protocol, 24 h expiry) and registers it with each configured hub, then heartbeats every 30 s so the hub can drop dead entries (`crates/roat-core/src/hub.rs:533`, `backend/src/main.rs:54-56`, `crates/roat-core/src/engine.rs` heartbeats via `hub.rs:485`). The hub stores a descriptor only if its signature verifies, its timestamp is fresh, and it passes syntax/expiry checks (`crates/roat-core/src/hub.rs:236-260`).

Clients fetch the directory and verify two layers themselves: the hub's response signature against the pinned fingerprint, then each descriptor's own signature (`crates/roat-core/src/hub.rs:506-529`, `crates/roat-core/src/proto.rs:704-731`). Verified, unexpired nodes merge into the client's relay list (`backend/src/lib.rs:452-490`). The relay that holds a recipient's mailbox is picked deterministically by hashing the recipient userid — `Sha256(userid)[0] % nodes.len()` — so sender and recipient independently agree on the same node without any registry (`crates/roat-core/src/engine.rs:281-292`). Your own mailbox is registered on every relay you configured and polled from all of them (`crates/roat-core/src/engine.rs:697-712`).

## What the hub never sees

The hub is directory-only: it stores no mailboxes, and it never learns the user→node mapping, because clients compute that mapping locally by hashing the recipient ID (`crates/roat-core/src/hub.rs:1-3`, `crates/roat-core/src/engine.rs:281-292`). The hub only observes node addresses, advertised capacity/region, heartbeats, descriptor fields, and connecting peer IPs (used for per-IP rate limiting) (`crates/roat-core/src/hub.rs:214-222`, `crates/roat-core/src/hub.rs:255`). No hub is required — manual relay lists keep working with discovery disabled.
