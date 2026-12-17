# Security Policy

roat seals message content on the sender's device and hands relays an opaque
envelope, so the security-relevant surface is the envelope, the node/hub
isolation boundary, key handling, and the updater. This document explains what
is in scope and how to report a problem.

For the full threat model — what relays and hubs can and cannot see, metadata
exposure, and known limitations such as the absence of forward secrecy — read
[docs/security-model.md](docs/security-model.md).

## Supported versions

Security fixes land on the newest published release. Older releases are not
patched — upgrade.

| Component | Supported |
|---|---|
| roat desktop app | Latest release (currently the `0.6.x` series) |
| roat relay node / hub | Latest release of this repository |

## Reporting a vulnerability

Report privately, never in a public issue.

- Use GitHub's private vulnerability reporting for this repository: open the
  **Security** tab and choose **Report a vulnerability** (security advisories).
  This opens a private draft advisory visible only to you and the maintainers.
- Do not open a public issue, discussion, or pull request for a suspected
  vulnerability.

## What to include

- **Version** — the release tag you are running (app or node).
- **Mode** — desktop app, `roat --node` (relay node), or `roat --hub` (hub).
- **Reproduction** — the smallest sequence that triggers the issue.
- **Impact** — what an attacker gains (read mail, forge a sender, impersonate a
  node, corrupt state, and so on).
- **Environment** — OS and architecture.
- **Logs** — relevant output, with secrets redacted.

Never paste your 24-word recovery phrase, a `*.key` file (`device.key`,
`node.key`, `hub.key`), or any other private key into a report. Mailbox tokens
are derived from your keys — redact them too.

## Scope

In scope:

- **Sealed-envelope correctness** — a relay or an on-path observer must not be
  able to read, forge, or link envelope contents (`crates/xsro-rs`,
  `crates/roat-core/src/relay.rs`).
- **Node/hub isolation** — a node must not be able to read mail: mailboxes hold
  opaque xsro-sealed envelopes and poll/fetch/delete require the mailbox
  owner's Ed25519 signature. A hub must not be able to forge node descriptors:
  descriptors are signed by each node's own key and the hub's key only signs its
  own responses, which clients pin by fingerprint
  (`crates/roat-core/src/hub.rs`, `crates/roat-core/src/relay.rs`).
- **Key handling** — identity keys stored at rest (`device.key` `0600` on the
  client, `node.key` / `hub.key` in the node data dir) must not leak or be
  usable by another party.
- **Updater integrity** — the app update path verifies the release asset's
  SHA-256 digest before installing (`backend/src/lib.rs`); the node updater
  smoke-tests and rolls back (`node/scripts/update-node.sh`). A way to get an
  unsigned or tampered build installed is in scope.

Out of scope (documented limitations, not bugs):

- Plaintext TCP transport and the connection metadata it exposes
  (`docs/security-model.md`).
- Absence of forward secrecy in the current envelope.
- Anything that first requires a compromised device or a leaked recovery phrase.

## Response expectations

Maintainers acknowledge reports and triage them as capacity allows. We do not
promise a fixed response or fix deadline. When a fix is ready it ships in the
next release; reporters are credited in the advisory unless they ask otherwise.
