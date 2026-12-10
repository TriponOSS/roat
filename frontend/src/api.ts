// Tauri invoke wrapper: legacy-command fallback for old backends,
// invite-kind check, and snapshot shape normalization (one place).
import { invoke } from "@tauri-apps/api/core";
import type { Server, Snapshot } from "./types";

// Legacy backend compat: *_server commands arrived after *_rack. Old
// binaries (only possible when running the frontend standalone) get the
// rack command with serverId translated back to rackId.
const LEGACY_CMD: Record<string, string> = {
  create_server: "create_rack", convert_group_to_server: "convert_group_to_rack",
  accept_server: "accept_rack", rename_server: "rename_rack",
  add_channel_to_server: "add_group_to_rack", remove_channel_from_server: "remove_group_from_rack",
  move_channel_in_server: "move_group_in_rack", add_server_member: "add_rack_member",
  remove_server_member: "remove_rack_member", leave_server: "leave_rack",
  set_server_profile: "set_rack_profile", delete_server: "delete_rack",
  set_server_channel_category: "set_group_category", set_server_default_channel: "set_default_channel",
};

export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    const msg = String(e);
    const notFound = /not found|unknown command|no such command|invalid command/i.test(msg);
    const legacy = LEGACY_CMD[cmd];
    if (legacy && notFound) {
      const a: Record<string, unknown> = { ...(args ?? {}) };
      if ("serverId" in a) { a.rackId = a.serverId; delete a.serverId; }
      const res = await invoke<T>(legacy, a);
      if (res && typeof res === "object" && "rack_id" in (res as Record<string, unknown>)) {
        return { ...(res as Record<string, unknown>), server_id: (res as Record<string, unknown>).rack_id } as T;
      }
      return res;
    }
    // Old backends only mint server invites under the legacy kind name.
    if (cmd === "export_invite" && args?.kind === "server" && /kind/i.test(msg)) {
      return invoke<T>(cmd, { ...args, kind: "rack" });
    }
    throw e;
  }
}

// Invite codes carry kind "group" | "rack" on the wire (core is unchanged);
// newer previews may say "server". Accept both names explicitly — never
// infer "server" from "not group", so a future kind can't mislabel.
export const isServerInviteKind = (kind: string) => kind === "server" || kind === "rack";

// One normalization point for snapshot shapes across backend versions:
// servers may arrive as {servers, server_id, channels} (current) or the
// legacy {racks, rack_id, groups}. UI code only sees the current shape.
export function normalizeSnapshot(s: Snapshot): Snapshot {
  const raw = (s.servers ?? s.racks) as (Server & { rack_id?: string })[] | undefined;
  if (!raw) return s;
  return {
    ...s,
    servers: raw.map((r) => ({ ...r, server_id: r.server_id ?? r.rack_id ?? "", groups: r.groups ?? r.channels ?? [] })),
  };
}

