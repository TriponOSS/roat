# Security model

roat's threat model is simple: the transport and the servers are untrusted. Message contents are sealed end-to-end, and nodes and hubs only ever see opaque bytes and signed metadata. This document states what each party can and cannot do, which keys matter, and the limits that bound abuse.

## What a node can and cannot do

A relay node stores and forwards sealed envelopes. It has **no message keys**, so it cannot read, forge, or decrypt message contents; the [XSRO v3 envelope](protocol.md) is opened only on the client with the recipient's private keys (`crates/xsro-rs/src/lib.rs:681-688`).

What a node does see: mailbox tokens, envelope metadata (recipient/sender key ids, message id, sizes), deposit timing, and connecting peer IPs. Poll and delete require the mailbox owner's Ed25519 signature, so a node cannot hand mail to anyone else or let a third party delete it (`crates/roat-core/src/relay.rs:372-386`, `crates/roat-core/src/relay.rs:404-427`). A node can withhold or drop mail (censorship), but it cannot alter a payload without breaking the sealed envelope's authentication.

## What a hub can and cannot do

A hub is a directory only. It stores no mailboxes and never learns the user→node mapping, because each client computes that mapping locally by hashing the recipient ID (`crates/roat-core/src/hub.rs:1-3`, `crates/roat-core/src/engine.rs:281-292`).

A hub **cannot forge node entries**: every descriptor is signed by the node's own Ed25519 key, and clients verify every descriptor signature themselves before trusting it (`crates/roat-core/src/proto.rs:704-731`, `crates/roat-core/src/hub.rs:506-529`). The hub's own key only signs its responses (`ok_register`, `ok_heartbeat`, `ok_list`), and clients pin that key by fingerprint, so a hub cannot impersonate a different hub (`crates/roat-core/src/proto.rs:694`, `crates/roat-core/src/hub.rs:465-470`).

A hub can still censor (omit entries), serve stale-but-valid descriptors until they expire, and observe which nodes registered and from which IPs. A hub going down is not an outage: cached signed descriptors serve until expiry, and known nodes keep working.

## Identity keys and what to back up

| Key | Where | Purpose | Back up? |
|---|---|---|---|
| Recovery phrase (24 words) | shown at onboarding | Root of the whole identity | **Yes — this is the identity.** Anyone with it holds the account. |
| `state.sealed` | client data dir | Sealed contacts, history, outbox, settings | Yes, for device continuity |
| `device.key` | client data dir | Unwraps the v2 state key on this device | Optional; device-local convenience |
| `node.key` | node data dir (hub-registration mode) | Node Ed25519 identity | Yes, privately |
| `hub.key` | hub data dir | Hub Ed25519 identity (its fingerprint) | Yes, privately |

The 24-word phrase is a BIP39 mnemonic over 32 bytes of entropy and derives all identity keys (`crates/roat-core/src/identity.rs:160-179`). Holding it means holding the identity by design. `device.key` is a random 32-byte file created `0600`; it only avoids typing the phrase on a trusted device and is never needed for seed-based recovery (`backend/src/lib.rs:76-110`). `node.key` and `hub.key` are raw Ed25519 seeds; anyone holding them can impersonate that node or hub (`crates/roat-core/src/hub.rs:429`, `backend/src/main.rs:33`). The node's `registry.json` + `mailboxes/*.jsonl` are the node's data; back up the whole directory, treating `node.key` as a secret (`docs/self-hosting/README.md`).

## Recovery is seed-phrase-only

There is no server-side account recovery. `from_phrase` re-derives the identity from the mnemonic (`crates/roat-core/src/identity.rs:175-181`), and a v2 sealed state can be unwrapped with the phrase alone via `load_sealed_v2_seed` (`crates/roat-core/src/state.rs:723-731`). Losing the phrase means losing the identity; losing only `device.key` means you re-enter the phrase (or, on the same device, `delete_device_key` rotates back to seed-only sealing) (`backend/src/lib.rs:930-941`).

## Local PIN lock and "forget account"

The optional PIN lock is a **UI gate**, not a second encryption layer: the identity is already sealed by the phrase/device keys underneath, and the core stays loaded while locked (`crates/roat-core/src/state.rs:321-323`, `backend/src/lib.rs:28-30`). The PIN is stored as an Argon2id hash inside the sealed state (`backend/src/lib.rs:393-411`), and `set_lock_pin` enforces a 6-character minimum on set (`backend/src/lib.rs:807-808`). Failed unlocks trigger an in-memory lockout: after 5 failures the wait doubles from 30 s, capped at 15 minutes (`backend/src/lib.rs:896-903`).

`forget_account` wipes the in-memory core and deletes both `state.sealed` and `device.key` — this is destructive and unrecoverable without the phrase (`backend/src/lib.rs:913-928`). `delete_device_key` is narrower: it removes only the device wrap and re-seals in seed-only mode (`backend/src/lib.rs:930-941`).

## Transport

**Transport is plaintext TCP today.** Envelope contents are sealed end-to-end, so a network observer cannot read messages, but connection metadata — who connects, when, and how much — is visible on the wire. A node address may be given as an `https://` URL, in which case the same JSON is exchanged over HTTPS instead of raw TCP (`crates/roat-core/src/proto.rs:592-597`); otherwise the transport is unencrypted. Run nodes behind VPN or TLS termination on hostile networks until an encrypted transport is available.

## Abuse limits

| Limit | Value | Source |
|---|---|---|
| TCP/HTTP frame cap | 2 MiB | `crates/roat-core/src/proto.rs:8` |
| Reported envelope size cap | 1536 KiB | `crates/roat-core/src/proto.rs:9` |
| Envelope field caps | suite ≤ 256, ids ≤ 128, encapsulation ≤ 4096, sig ≤ 256, sig_pq ≤ 8192, ciphertext ≤ 1 600 000 | `crates/roat-core/src/relay.rs:63-90` |
| Messages per mailbox | 1000 | `crates/roat-core/src/relay.rs:15` |
| Bytes per mailbox | 8 MiB | `crates/roat-core/src/relay.rs:16` |
| Deposits per mailbox per minute | 120 | `crates/roat-core/src/relay.rs:18` |
| Delete batch | ≤ 1000 ids | `crates/roat-core/src/relay.rs:411-413` |
| Concurrent connections per node | 512 | `crates/roat-core/src/relay.rs:19` |
| Hub register rate | 20 per IP per 10 min | `crates/roat-core/src/hub.rs:255` |
| Hub list rate | 60 per IP per 10 min | `crates/roat-core/src/hub.rs:324` |
| Descriptors per hub | 10 000 | `crates/roat-core/src/hub.rs:17` |

Replay protection: the relay rejects a repeated register/poll/delete signature within a 10-minute window (`crates/roat-core/src/relay.rs:175-190`), and clients dedupe inbound message ids through a replay store claiming each message id once (`crates/roat-core/src/engine.rs:25-31`, `crates/roat-core/src/engine.rs:832-848`). Open public hubs still need operator monitoring; the limits bound resource use but do not make a server safe to run unattended.

## Reporting a vulnerability

Do not open a public issue for security problems. Report privately using the process in [`SECURITY.md`](../SECURITY.md).
