// Dev-only browser preview harness.
//
// Loaded by src/main.tsx only when `import.meta.env.DEV` is true, the page is
// not running inside Tauri, and the URL carries `?preview`. It installs a
// minimal `window.__TAURI_INTERNALS__` so `invoke`/`getCurrentWindow` resolve,
// and answers the boot commands from a fixture snapshot.
//
// Purpose: work on layout and styling (`npm run dev` + `http://localhost:1420/?preview`,
// adding `&newui` to open the New UI experiment directly) without a Rust/Tauri build.
// main.tsx owns the `newui` flag, so it also works with a real bridge (`&bridge`). Mutating commands are accepted and ignored; the
// fixture never reflects them, so this must not be used to check behaviour.
import type { Msg, Snapshot } from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

const NOW = Date.now();
const minsAgo = (n: number) => NOW - n * 60_000;

const ME = "roat1zq4m8xk2v7c9b3n6h1t5r0w4y8p2s6d3f7g5";
const BEN = "roat1k9d3f7g5j2m6p8s4v0x1z5c7b3n9h1t5r2w8";
const CLEO = "roat1t5r2w8k9d3f7g5j2m6p8s4v0x1z5c7b3n9h1";
const DEV = "roat1n9h1t5r2w8k9d3f7g5j2m6p8s4v0x1z5c7b3";
const ERIN = "roat1p8s4v0x1z5c7b3n9h1t5r2w8k9d3f7g5j2m6";

const TEAM = "g_7f3a91c4b2e8";
const S_CHAT = "g_2b8d40f1a6c3";
const S_DESIGN = "g_5e1c93a7d0b4";
const S_RELEASE = "g_9a4d27e5c1f8";

// 16x12 PNG, generated for the fixture: stands in for an image attachment.
const IMG =
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAIAAADkharWAAABXklEQVR42g3LIavGIBiA0fvDvmZcW1wz2hZNDh6EgUFMbxGDYVhmMln8bXenn78fS7E21s46WJplWCfLsi7WzYosYRXWw3pZfz+mYm7MnXkwNdMwT6ZlXsybGZnCLMyH+TK/MBRjY+yMg6EZhnEyLONi3IzIEEZhPIyX8YWu6Bt9px90TTf0k27pF/2mR7rQC/2hv/QvNEXbaDvtoGmaoZ00S7toNy3ShFZoD+2lfaEq6kbdqQdVUw31pFrqRb2pkSrUQn2oL/ULWZE38k4+yJpsyCfZki/yTY5kIRfyQ37JXxCFbMiOHIhGDHIiFrmQG4mIIAV5kBf5QlKkjbSTDpImGdJJsqSLdJMiSUiF9JBe0heCImyEnXAQNMEQToIlXISbEAlCKISH8BK+4BV+w+/4A6/xBn/iLf7C3/iIF3zBP/gX/wWncBtuxx04jTO4E2dxF+7GRZzgCu7Bvbh/0cgvUDCzy44AAAAASUVORK5CYII=";

const msg = (m: Partial<Msg> & { id: string; dir: string; ts: number; body: string }): Msg => ({
  delivered: true,
  sent: true,
  read: false,
  ...m,
});

const HISTORY: Record<string, Msg[]> = {
  [BEN]: [
    msg({ id: "m1", dir: "in", from_userid: BEN, ts: minsAgo(620), body: "pushed the mailbox fix, can you take a look before I tag it?", read: true }),
    msg({ id: "m2", dir: "out", ts: minsAgo(615), body: "reading now", delivered: true, read: true }),
    msg({ id: "m3", dir: "out", ts: minsAgo(604), body: "the retry looked right, but the poll loop still holds the core for ~600ms", delivered: true, read: true }),
    msg({ id: "m4", dir: "in", from_userid: BEN, ts: minsAgo(540), body: "that is the core_busy window, the UI already retries", read: true, reactions: { [CLEO]: "👍" } }),
    msg({ id: "m5", dir: "in", from_userid: BEN, ts: minsAgo(430), body: "do we ship the relay change in the same release?", read: true }),
    msg({ id: "m6", dir: "out", ts: minsAgo(425), body: "yes, it is wire compatible", delivered: true, read: true, reply_to: "m5", reply_from: BEN, reply_body: "do we ship the relay change in the same release?" }),
    msg({ id: "m7", dir: "in", from_userid: BEN, ts: minsAgo(240), body: "descriptor dump from the new node", read: true, file: { name: "node-descriptor.json", mime: "application/json", size: 18422, data_b64: "" } }),
    msg({ id: "m8", dir: "in", from_userid: BEN, ts: minsAgo(180), body: "screenshot of the mailbox list", read: true, file: { name: "mailboxes.png", mime: "image/png", size: 1214, data_b64: IMG } }),
    msg({ id: "m9", dir: "in", from_userid: BEN, ts: minsAgo(96), body: "typo in the docs, s/recieve/receive", read: true, edited: true }),
    msg({ id: "m10", dir: "in", from_userid: BEN, ts: minsAgo(64), body: "scratch that, wrong channel", read: true, deleted: true }),
    msg({ id: "m11", dir: "out", ts: minsAgo(12), body: "on it, the docs move into docs/ with the monorepo", delivered: false, sent: false, pending: true, starred: true }),
  ],
  [CLEO]: [
    msg({ id: "c1", dir: "out", ts: minsAgo(2900), body: "sent you the invite", delivered: true, read: true }),
    msg({ id: "c2", dir: "in", from_userid: CLEO, ts: minsAgo(2880), body: "got it, pinning the fingerprint now", read: true }),
    msg({ id: "c3", dir: "in", from_userid: CLEO, ts: minsAgo(1440), body: "the relay in Helsinki answers in 40ms from here", read: true }),
  ],
  ["group:" + TEAM]: [
    msg({ id: "t1", dir: "in", from_userid: CLEO, ts: minsAgo(300), body: "standup in 10", read: true, read_by: [BEN, DEV] }),
    msg({ id: "t2", dir: "out", ts: minsAgo(296), body: "will be there", delivered: true, read: true, read_by: [CLEO] }),
    msg({ id: "t3", dir: "in", from_userid: DEV, ts: minsAgo(210), body: "anyone else seeing slow polls on the Tokyo node?", read: true }),
    msg({ id: "t4", dir: "in", from_userid: CLEO, ts: minsAgo(115), body: "yes, opening an issue with the trace", read: true, mentions: [ME] }),
  ],
  ["group:" + S_CHAT]: [
    msg({ id: "s1", dir: "in", from_userid: BEN, ts: minsAgo(880), body: "v0.2.0 of the relay is out, `node-v0.2.0` tag", read: true, read_by: [CLEO, DEV] }),
    msg({ id: "s2", dir: "out", ts: minsAgo(870), body: "updating the test node now", delivered: true, read: true, read_by: [BEN] }),
    msg({ id: "s3", dir: "in", from_userid: DEV, ts: minsAgo(320), body: "hub list looks stable after the restart", read: true }),
    msg({ id: "s4", dir: "out", ts: minsAgo(300), body: "nice. keeping the old relay address alive for a week", delivered: true, read: true, reactions: { [DEV]: "🎉", [BEN]: "👍" } }),
  ],
  ["group:" + S_DESIGN]: [
    msg({ id: "d1", dir: "in", from_userid: CLEO, ts: minsAgo(1500), body: "new icon set is in, stroke width normalised to 1.5", read: true }),
    msg({ id: "d2", dir: "out", ts: minsAgo(1480), body: "much cleaner", delivered: true, read: true }),
  ],
  ["group:" + S_RELEASE]: [
    msg({ id: "r1", dir: "in", from_userid: ME, ts: minsAgo(60), body: "release checklist is in docs/releasing.md", read: true }),
  ],
};

const SNAPSHOT: Snapshot = {
  unlocked: true,
  has_saved: true,
  auth_mode: "device",
  userid: ME,
  display_name: "Ada L.",
  recipient_key_id: "9f2c41ab7d8e0356c1",
  sender_key_id: "3bd7a02e9c64f185da",
  contacts: [
    { userid: BEN, name: "Ben", relay_addr: "relay.ada.dev:4001", relay_state: "ok", recipient_key_id: "a1b2c3d4e5f60718", sender_key_id: "0f1e2d3c4b5a6978" },
    { userid: CLEO, name: "Cleo", relay_addr: "194.36.10.7:4001", relay_state: "err", recipient_key_id: "c1d2e3f405162738", sender_key_id: "8a7b6c5d4e3f2011" },
    { userid: DEV, name: "Dev (work)", relay_addr: "relay.ada.dev:4001", relay_state: "unknown", recipient_key_id: "1122334455667788", sender_key_id: "8877665544332211" },
    { userid: ERIN, name: "Erin", pending: true },
  ],
  groups: [
    { group_id: TEAM, name: "Team", accepted: true, members: [ME, BEN, CLEO, DEV], owner_userid: ME, revision: 4, relay_state: "ok" },
    { group_id: S_CHAT, name: "general", accepted: true, members: [ME, BEN, CLEO, DEV], owner_userid: ME, revision: 2, relay_state: "ok" },
    { group_id: S_DESIGN, name: "design", accepted: true, members: [ME, CLEO], owner_userid: CLEO, revision: 1, relay_state: "ok" },
    { group_id: S_RELEASE, name: "releases", accepted: true, members: [ME], owner_userid: ME, revision: 1, relay_state: "unknown" },
  ],
  servers: [
    {
      server_id: "srv_roat",
      name: "roat core",
      owner_userid: ME,
      revision: 3,
      accepted: true,
      members: [ME, BEN, CLEO, DEV],
      description: "Protocol work, releases and self-hosting for the relay side.",
      default_group_id: S_CHAT,
      created_ms: minsAgo(50_000),
      channels: [
        { group_id: S_CHAT, name: "general", category: "Text" },
        { group_id: S_DESIGN, name: "design", category: "Text" },
        { group_id: S_RELEASE, name: "releases", category: "Meta" },
      ],
    },
  ],
  history: HISTORY,
  outbox_len: 1,
  nodes: ["relay.ada.dev:4001", "194.36.10.7:4001"],
  hubs: ["hub.ada.dev:4002@7c4d9a02b5e18f36"],
  node_status: [
    { addr: "relay.ada.dev:4001", state: "ok", at_ms: NOW },
    { addr: "194.36.10.7:4001", state: "err", error: "connection refused", at_ms: minsAgo(9) },
  ],
  discovered: [
    { addr: "vps-eu-01.example.net:4001", type: "node", capacity: 1000, region: "eu-north" },
    { addr: "hub.example.net:4002", type: "hub", capacity: 0, region: "eu-north" },
  ],
  pinned: [BEN],
  archived: [],
  muted: [],
  typing: [BEN],
  auto_available: true,
  friend_requests: [{ userid: ERIN, name: "Erin", ts: minsAgo(48), recipient_key_id: "5566778899001122", sender_key_id: "2211009988776655" }],
  ui_locked: false,
  lock_enabled: false,
  lock_timeout_sec: 300,
  drafts: { [BEN]: "on it, the docs move into" },
};

// Commands that must answer during boot; everything else is accepted and
// ignored so the fixture cannot pretend to reflect a mutation.
const REPLIES: Record<string, unknown> = {
  get_snapshot: SNAPSHOT,
  get_status: { unlocked: true, has_saved: true, auto_available: true, lock_enabled: false, userid: ME, display_name: "Ada L." },
  get_drafts: SNAPSHOT.drafts,
  get_gif_api_key: null,
  get_version: "0.6.10",
  app_version: "0.6.10",
  unlock_auto: null,
  read_conversation: null,
  poll_now: null,
  // Fixture attachments carry their bytes inline; nothing to fetch here.
  get_attachment: "",
};

export function installPreview() {
  const internals = {
    invoke: async (cmd: string) => {
      if (cmd.startsWith("plugin:")) return 0;
      if (cmd in REPLIES) return REPLIES[cmd];
      console.debug("[preview] ignoring command", cmd);
      return null;
    },
    transformCallback: () => 0,
    unregisterCallback: () => undefined,
    convertFileSrc: (p: string) => p,
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
  };
  window.__TAURI_INTERNALS__ = internals;
  console.info("[preview] fixture snapshot installed; mutations are ignored");
}
