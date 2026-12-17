# Protocol

This document is the wire contract between the roat client, relay nodes, and hubs. It is grounded in the implementation; every size, field, and version below cites the source line that defines it. Two independent layers sit on the wire:

- the **XSRO v3 envelope** — the sealed message payload (`crates/xsro-rs/src/lib.rs`);
- the **relay** and **hub** request/response framing and JSON shapes (`crates/roat-core/src/{proto,relay,hub}.rs`).

## Protocol and format versions

| Item | Value | Source |
|---|---|---|
| Envelope version | `3` | `crates/xsro-rs/src/lib.rs:26` |
| Envelope suite string | `HPKE-X25519MLKEM1024-SHA384-AES256GCM+Ed25519+MLDSA87` | `crates/xsro-rs/src/lib.rs:27` |
| Node descriptor `protocol` field | `1` | `crates/roat-core/src/hub.rs:549` |
| Invite code format version | `1` (`InviteCode.v`) | `crates/roat-core/src/state.rs:274` |

## Envelope format (XSRO v3)

An envelope is HPKE base mode over a hybrid X25519 + ML-KEM-1024 KEM (RFC 9180, KEM id `0x0043`), HKDF-SHA-384 key schedule, and AES-256-GCM AEAD, signed with both Ed25519 and ML-DSA-87 (`crates/xsro-rs/src/lib.rs:1-8`, `crates/xsro-rs/src/lib.rs:390-419`, `crates/xsro-rs/src/lib.rs:472`). The hybrid shared secret is combined with SHA3-256 over the label `MLKEM1024-X25519` (`crates/xsro-rs/src/lib.rs:462-467`). Only v3 is implemented.

`EnvelopeV3` fields (`crates/xsro-rs/src/lib.rs:504-517`):

| JSON field | Type | Meaning |
|---|---|---|
| `version` | int | Envelope version, always `3`. |
| `suite` | string | Suite string above. |
| `recipientKeyId` | string | SPKI-derived key id of the recipient bundle. |
| `senderKeyId` | string | SPKI-derived key id of the sender's signer bundle. |
| `messageId` | string | base64url, 16 random bytes; the mailbox message id. |
| `encapsulation` | string | base64url KEM encapsulation `ct_mlkem || eph_pub`. |
| `ciphertext` | string | base64url AES-256-GCM output. |
| `signature` | string | base64url Ed25519 signature. |
| `signaturePq` | string | base64url ML-DSA-87 signature. |

Key and encoding sizes (`crates/xsro-rs/src/lib.rs:30-34`):

| Constant | Bytes |
|---|---|
| `MLKEM_EK_BYTES` (encapsulation key) | 1568 |
| `MLKEM_CT_BYTES` (KEM ciphertext) | 1568 |
| `ENC_BYTES` (encapsulation = ML-KEM ct + 32-byte ephemeral X25519 pub) | 1600 |
| `MLDSA_PUB_BYTES` (ML-DSA-87 public key) | 2592 |
| `MLDSA_SIG_BYTES` (ML-DSA-87 signature) | 4627 |

The maximum plaintext is `MAX_MESSAGE_BYTES = 16 MiB` (`crates/xsro-rs/src/lib.rs:28`). Canonical AAD/signature/info inputs use a length-prefixed encoding with domains `XSRO/v3/hpke-info`, `XSRO/v3/envelope/aad`, and `XSRO/v3/envelope/sig` (`crates/xsro-rs/src/lib.rs:36-38`, `crates/xsro-rs/src/lib.rs:355`). A relay-side signer public key is `PQ_PUBKEY_LEN = 2592` bytes (`crates/roat-core/src/proto.rs:11`).

### Relay-side envelope validation

Before accepting a deposit, a node re-checks the envelope (`crates/roat-core/src/relay.rs:58-90`): version must be `3`; `message_id` non-empty, ≤ 128 bytes, strict base64url; and per-field length caps `suite ≤ 256`, `recipient_key_id ≤ 128`, `sender_key_id ≤ 128`, `encapsulation ≤ 4096`, `signature ≤ 256`, `signature_pq ≤ 8192`, `ciphertext ≤ 1_600_000`. The `suite` must equal the exact v3 suite string.

## Framing

TCP frames are a 4-byte big-endian length followed by that many bytes of JSON. The cap is `MAX_FRAME = 2 MiB` on both write and read (`crates/roat-core/src/proto.rs:8`, `crates/roat-core/src/proto.rs:231-247`, `crates/roat-core/src/proto.rs:259-278`). The HTTP path enforces the same 2 MiB cap on the response body (`crates/roat-core/src/proto.rs:586`).

## Relay transport

A node address is either `host:port` (raw TCP) or an `http(s)://` URL. When the address starts with `http://`/`https://` the client POSTs the same `ClientReq` JSON and parses a `RelayResp` (`crates/roat-core/src/proto.rs:592-597`, `crates/roat-core/src/proto.rs:574-590`). A bare origin gets `/relay` appended; an address that already carries a path is used as-is (`crates/roat-core/src/proto.rs:298-309`). TCP uses a 5 s connect timeout and 30 s read/write timeouts (`crates/roat-core/src/proto.rs:598-620`); the HTTP client uses a 30 s total timeout and a `roat/<version>` user agent (`crates/roat-core/src/proto.rs:311-321`).

### Relay request/response shapes

`ClientReq` is tagged by `kind` (snake_case) (`crates/roat-core/src/proto.rs:174-201`):

| `kind` | Fields |
|---|---|
| `register` | `token`, `userid`, `signer_ed_b64`, `signer_pq_b64`, `ts`, `sig_b64` |
| `deposit` | `token`, `recipient_signer_ed_b64`, `envelope` |
| `poll` | `token`, `ts`, `sig_b64` |
| `delete` | `token`, `ids`, `ts`, `sig_b64` |

`RelayResp` is tagged by `kind` (`crates/roat-core/src/proto.rs:211-228`):

| `kind` | Fields |
|---|---|
| `ok_register` | — |
| `ok_deposit` | `id` |
| `ok_poll` | `messages` (`{ id, envelope }[]`), `has_more` |
| `ok_delete` | `deleted` |
| `err` | `error` |

A stored message is `StoredMsg { id, envelope }` (`crates/roat-core/src/proto.rs:204-207`).

### Signed request messages

Register/poll/delete carry an Ed25519 signature over a length-prefixed message (`lp_signing_bytes`: each part framed `u32 BE len || bytes`) (`crates/roat-core/src/proto.rs:16-23`, `crates/roat-core/src/proto.rs:629-648`):

```
register = LP["roat/v1/register", token, ts-decimal]
poll     = LP["roat/v1/poll",     token, ts-decimal]
delete   = LP["roat/v1/delete",   token, ts-decimal, id, id, ...]
```

Timestamps must be within ±10 minutes (`ts_fresh`, `crates/roat-core/src/proto.rs:25-27`).

## Mailbox addressing and limits

A mailbox token is exactly 64 lowercase hex characters — the path-traversal guard, since every token reaching a mailbox path has passed it (`crates/roat-core/src/relay.rs:28-33`). Register must satisfy `userid == derive_userid_from_signer(ed, pq)` and `token == mailbox_token(userid)`, then verify the Ed25519 signature and reject replays (`crates/roat-core/src/relay.rs:259-300`). Deposit requires the deposited `recipient_signer_ed_b64` to equal the registered key (`crates/roat-core/src/relay.rs:311-322`).

| Limit | Value | Source |
|---|---|---|
| Messages per mailbox | 1000 | `crates/roat-core/src/relay.rs:15` |
| Bytes per mailbox (estimated) | 8 MiB | `crates/roat-core/src/relay.rs:16` |
| Poll page size (estimated) | 1 400 000 B | `crates/roat-core/src/relay.rs:17` |
| Deposits per mailbox per minute | 120 | `crates/roat-core/src/relay.rs:18` |
| Concurrent connections | 512 | `crates/roat-core/src/relay.rs:19` |
| Idle connection timeout | 60 s | `crates/roat-core/src/relay.rs:20` |
| Envelope estimated size cap | 1536 KiB (`MAX_ENVELOPE_JSON`) | `crates/roat-core/src/proto.rs:9`, `crates/roat-core/src/relay.rs:326-331` |
| Delete batch | ≤ 1000 ids, each 1–128 bytes | `crates/roat-core/src/relay.rs:411-413` |

The estimated size of a stored message is `64 + id.len() + envelope_estimated_size`, where the envelope size sums its string fields plus a 160-byte constant (`crates/roat-core/src/relay.rs:35-55`).

## Sealed-state format

`state.sealed` is XChaCha20-Poly1305 (24-byte nonce) over the JSON-serialized `AppState` (`crates/roat-core/src/state.rs:434-443`, `crates/roat-core/src/state.rs:481-518`).

**v1** (`SealedFile`) fields: `v`, `salt_b64`, `nonce_b64`, `data_b64`, `mode` (`crates/roat-core/src/state.rs:434-443`). The key is Argon2id over the passphrase (`crates/roat-core/src/state.rs:449-462`) or, in seed mode, HKDF-SHA256 over the BIP39 entropy with info `roat/seal-key-v1` (`crates/roat-core/src/state.rs:473-479`).

**v2** (`SealedFileV2`) adds `wrap_seed_nonce_b64`, `wrap_seed_data_b64`, `wrap_dev_nonce_b64`, `wrap_dev_data_b64` (`crates/roat-core/src/state.rs:607-617`). A random 32-byte state key wraps the payload; that state key is itself wrapped twice, once by the seed-derived key (`hkdf32(entropy, salt, "roat/seal-key-v1")`) and once by the device key (`hkdf32(device_key, salt, "roat/device-wrap-v1")`) (`crates/roat-core/src/state.rs:664-691`). Either wrap can recover the state key: the phrase via `load_sealed_v2_seed` (`crates/roat-core/src/state.rs:723-731`), the device via `load_sealed_v2_device` (`crates/roat-core/src/state.rs:734-744`).

## Node descriptor (hub protocol, Network v2)

`NodeDescriptor` (`crates/roat-core/src/proto.rs:651-661`):

| Field | Type | Notes |
|---|---|---|
| `node_id` | string | base64url Ed25519 public key (verified to equal `signer_pub_b64`) |
| `signer_pub_b64` | string | Ed25519 public key |
| `addrs` | string[] | 1–8 advertised addresses |
| `node_type` | string | `"node"` or `"hub"` |
| `capacity` | u64 | advertised mailbox slots |
| `region` | string | free-form label |
| `protocol` | u32 | descriptor protocol version (`1`) |
| `expires_ms` | u64 | expiry, > now and ≤ 24 h ahead |

`DescriptorRecord { descriptor, sig_b64, ts }` (`crates/roat-core/src/proto.rs:663-667`). The descriptor is signed over a length-prefixed message beginning `roat/hub/register/v1` (`crates/roat-core/src/proto.rs:669-688`). Verification (`verify_descriptor_record`) requires a 32-byte public key whose base64url equals `node_id`, a 64-byte signature, and a valid Ed25519 signature (`crates/roat-core/src/proto.rs:704-731`).

### Hub request/response shapes

`HubReq` (tagged `kind`) (`crates/roat-core/src/proto.rs:734-747`): `register { record }`, `heartbeat { node_id, ts, sig_b64 }`, `list`.

`HubResp` (tagged `kind`) (`crates/roat-core/src/proto.rs:748-767`): `ok_register { hub_ts, sig_b64 }`, `ok_heartbeat { hub_ts, sig_b64 }`, `ok_list { hub_ts, records, sig_b64 }`, `err { error }`.

Signing messages (`crates/roat-core/src/proto.rs:690-702`):

```
heartbeat = "roat/hub/heartbeat/v1|{node_id}|{ts}"
hub ack   = "roat/hub/ack/v1|{kind}|{hub_ts}"
hub list  = "roat/hub/list/v1|{hub_ts}|" || json(records)
```

The heartbeat signature is verified against the stored descriptor's public key (`crates/roat-core/src/hub.rs:299-310`); ack/list signatures are verified by clients against the pinned hub fingerprint (`crates/roat-core/src/hub.rs:465-470`, `crates/roat-core/src/hub.rs:506-529`).

### Hub freshness and limits

| Limit | Value | Source |
|---|---|---|
| Heartbeat staleness (list drop) | 90 000 ms | `crates/roat-core/src/hub.rs:16` |
| Descriptors per hub | 10 000 | `crates/roat-core/src/hub.rs:17` |
| Descriptor max TTL | 24 h | `crates/roat-core/src/hub.rs:18` |
| Register rate | 20 per IP per 10 min | `crates/roat-core/src/hub.rs:255`, `crates/roat-core/src/hub.rs:214-222` |
| List rate | 60 per IP per 10 min | `crates/roat-core/src/hub.rs:324`, `crates/roat-core/src/hub.rs:214-222` |
| Concurrent connections | 512 | `crates/roat-core/src/hub.rs:19` |

Address syntax accepts `https://host…` or `host:port` (with bracketed IPv6), rejects whitespace/control characters and port 0 (`crates/roat-core/src/hub.rs:102-124`); `descriptor_valid` enforces node id ≤ 128 bytes, 1–8 valid addresses, node type, and expiry bounds (`crates/roat-core/src/hub.rs:224-234`). Clients require a pinned fingerprint for any non-loopback hub (`crates/roat-core/src/hub.rs:137-143`).

## Invite and contact payloads

`ContactCard` carries `userid`, optional `name`, recipient public keys, signer public keys, and an optional base64url JPEG `pic_b64` (`crates/roat-core/src/identity.rs:41-50`). It is encoded as base64url JSON; decoding rejects cards over 1 MiB and pictures over 700 000 bytes, and requires `userid` to match the derived userid of the embedded keys (`crates/roat-core/src/identity.rs:198-215`).

`InviteCode` is a base64url-encoded JSON object (`crates/roat-core/src/state.rs:245-258`):

| Field | Notes |
|---|---|
| `v` | format version, must be `1` |
| `kind` | `"group"` or `"server"` — the pre-rename wire value `"rack"` is still accepted |
| `nodes` | relay addresses to add on redeem; ≤ `MAX_INVITE_NODES` (8) |
| `descriptor` | the group descriptor (for `kind = "group"`) |
| `rack` | the server descriptor (for `kind = "server"`) |

Decoding rejects codes over `MAX_INVITE_LEN` (2 MiB) and enforces that exactly one descriptor is present for the declared kind (`crates/roat-core/src/state.rs:259-303`).

### The `rack` → `server` rename

The v0.6.10 release renamed "racks" to "servers" in code without changing the wire (`git log`: `b72ffab feat: v0.6.10 — … rename racks to servers in code (wire unchanged)`). Two field names deliberately keep their old spelling so older peers still interoperate:

- `ServerDescriptor.server_id` serializes as `"rack_id"`, because descriptors are owner-signed over their JSON bytes (`crates/roat-core/src/state.rs:178-181`).
- `InviteCode.server` serializes as `"rack"`, so codes minted by older clients still decode (`crates/roat-core/src/state.rs:254-255`).

Accepting both `"rack"` and `"server"` invite kinds keeps pre-rename codes redeemable (`crates/roat-core/src/state.rs:279-289`).
