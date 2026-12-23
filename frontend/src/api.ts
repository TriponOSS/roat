// Tauri invoke wrapper: core_busy retry, invite-kind check, and snapshot
// shape normalization (one place).
import { invoke } from "@tauri-apps/api/core";
import type { Snapshot } from "./types";

export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  // core_busy: the backend poll loop briefly holds the core for network
  // sync and reports commands that way BEFORE any mutation, so retrying
  // the same invoke is safe and invisible. A real PIN lock still surfaces
  // as "locked" immediately.
  for (let attempt = 0; ; attempt++) {
    try {
      return await invoke<T>(cmd, args);
    } catch (e) {
      if (String(e) === "core_busy" && attempt < 11) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      throw e;
    }
  }
}

// Invite codes carry kind "group" | "rack" on the wire (core is unchanged);
// newer previews may say "server". Accept both names explicitly — never
// infer "server" from "not group", so a future kind can't mislabel.
export const isServerInviteKind = (kind: string) => kind === "server" || kind === "rack";

// One normalization point for snapshot shapes: guarantee every server has
// server_id + channels arrays, and stamp every attachment with the address
// (`get_attachment`) that pulls its bytes — the snapshot no longer carries
// them. UI code only sees this shape.
export function normalizeSnapshot(s: Snapshot): Snapshot {
  if (s.history) {
    for (const [conv, msgs] of Object.entries(s.history)) {
      for (const m of msgs) {
        if (m.file) {
          m.file.conv = conv;
          m.file.msgId = m.id;
          m.file.index = 0;
        }
      }
    }
  }
  if (!s.servers) return s;
  return {
    ...s,
    servers: s.servers.map((r) => ({ ...r, server_id: r.server_id ?? "", channels: r.channels ?? [] })),
  };
}
