// Shared data shapes: backend snapshot, invites, UI state.
export interface Contact { userid: string; name: string; pending?: boolean; pic_b64?: string; recipient_key_id?: string; sender_key_id?: string; relay_addr?: string | null; relay_state?: string }
export interface GroupMemberDetail { userid: string; recipient_key_id: string; sender_key_id: string; pic_b64?: string }
export interface Group { group_id: string; name: string; accepted: boolean; members: string[]; members_detail?: GroupMemberDetail[]; owner_userid: string; revision: number; relay_state?: string }
export interface Server { server_id: string; rack_id?: string; channels?: { group_id: string; name: string; category?: string }[]; name: string; owner_userid: string; revision: number; accepted: boolean; members: string[]; members_detail?: { userid: string; pic_b64?: string }[]; groups: { group_id: string; name: string; category?: string }[]; pic_b64?: string; description?: string; default_group_id?: string; created_ms?: number }
export interface InvitePreview { kind: string; id: string; name: string; owner_userid: string; owner_name: string; nodes: string[]; member_count: number; revision: number; already_known: boolean; accepted: boolean }
export interface FriendRequest { userid: string; name: string; ts: number; pic_b64?: string; recipient_key_id?: string; sender_key_id?: string }
export interface GifItem { preview: string; full: string; title: string }
export interface FileData { name: string; mime: string; size: number; data_b64: string }
export interface Msg {
  id: string; dir: string; from_userid?: string; ts: number; body: string;
  delivered: boolean; sent?: boolean; read: boolean;
  reply_to?: string; reply_from?: string; reply_body?: string; forward_from?: string;
  file?: FileData; reactions?: Record<string, string>; edited?: boolean; deleted?: boolean; mentions?: string[]; read_by?: string[]; pending?: boolean; starred?: boolean;
}
export interface Snapshot {
  unlocked: boolean; has_saved: boolean; auth_mode?: string;
  userid?: string; display_name?: string;
  recipient_key_id?: string; sender_key_id?: string;
  contacts?: Contact[]; groups?: Group[];
  history?: Record<string, Msg[]>;
  outbox_len?: number; nodes?: string[]; hubs?: string[];
  node_status?: { addr: string; state: "ok" | "err" | "unknown"; error?: string | null; at_ms: number }[];
  discovered?: { addr: string; type: string; capacity: number; region: string }[];
  pinned?: string[]; archived?: string[]; muted?: string[]; typing?: string[]; auto_available?: boolean;
  friend_requests?: FriendRequest[];
  profile_pic_b64?: string;
  servers?: Server[]; racks?: Server[]; // racks = legacy backend key, same payload
  ui_locked?: boolean; lock_enabled?: boolean; lock_timeout_sec?: number;
  drafts?: Record<string, string>;
}
export interface PendingFile { name: string; mime: string; size: number; data_b64: string }
export interface Entry {
  conv: string; title: string; avatarId: string; isGroup: boolean;
  last?: Msg; unread: number; pinned: boolean; archived: boolean; muted?: boolean;
  group?: Group; contact?: Contact; relayState?: string;
}

export type Modal = "card" | "add" | "settings" | "forward" | "group" | "addnode" | "addhub" | "profile" | "server" | "invite" | null;
export type SettingsTab = "general" | "appearance" | "chats" | "notifications" | "gifs" | "lock" | "network" | "security" | "advanced" | "updates" | "about";
export type CtxMenu = { x: number; y: number; kind: "msg" | "chat"; conv: string; msg?: Msg } | null;
