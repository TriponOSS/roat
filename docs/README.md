# Documentation

Guides for using, running, and building roat. Everything here describes this repository at `main`.

## Start here

| Guide | Contents |
| --- | --- |
| [getting-started.md](getting-started.md) | install the app, create an identity, set a relay, add a contact, send a message |
| [faq.md](faq.md) | short answers: accounts, rooms, ports, updates, dead relays, platform support |
| [architecture.md](architecture.md) | components, message flow, discovery, what each party stores |
| [protocol.md](protocol.md) | envelopes, sealed state, relay and hub wire format, limits |
| [security-model.md](security-model.md) | threat model, key handling, what operators and observers learn |

## Run a relay

The relay side of the network lives in [`node/`](../node/README.md). A relay node stores sealed mailboxes; a hub is an optional directory of live nodes. Neither can read messages.

| Guide | Contents |
| --- | --- |
| [self-hosting/README.md](self-hosting/README.md) | what to run, requirements, environment reference, data, backup, migration |
| [self-hosting/systemd.md](self-hosting/systemd.md) | hardened systemd service on a VPS |
| [self-hosting/docker.md](self-hosting/docker.md) | the container image and compose hardening |
| [self-hosting/containers.md](self-hosting/containers.md) | hosts without systemd, watchdog, port forwarding |
| [self-hosting/auto-update.md](self-hosting/auto-update.md) | the daily update timer, the rollout gate, every override |

## Build and contribute

| Guide | Contents |
| --- | --- |
| [development/README.md](development/README.md) | prerequisites and the checks CI runs |
| [development/workspace.md](development/workspace.md) | cargo workspace layout and where a change belongs |
| [development/frontend.md](development/frontend.md) | Vite/React UI, Tauri config, how the halves wire together |
| [development/testing.md](development/testing.md) | test suites, examples, single-test recipes |
| [releasing.md](releasing.md) | app releases (`v*`) and relay releases (`node-v*`) |
| [monorepo.md](monorepo.md) | how the relay repository was merged in, and what moved where |
| [CONTRIBUTING.md](../CONTRIBUTING.md) · [SECURITY.md](../SECURITY.md) | contribution flow, vulnerability reports |
| [CHANGELOG.md](../CHANGELOG.md) | released versions, both tag streams |

## Conventions used in these docs

- Commands are relative to the repository root unless a step says otherwise.
- `path:line` references point at the source that backs a claim; line numbers move, so read them as pointers.
- Tag streams: `vX.Y.Z` for the desktop app, `node-vX.Y.Z` for the relay node and hub binaries.
