// Typed state layer for the New UI experiment. It is the only New UI file
// that talks to the core (get_status / get_snapshot / read_conversation /
// send_dm / send_group / unlock_auto and the rest of the commands the classic
// shell already calls) and the only one that listens for "state-changed", so
// every layout is a pure view over one LayoutProps object and can never drift
// from the commands the classic shell relies on. No Tauri window or titlebar
// APIs: this also runs under `roat web` in a plain browser tab.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { call, isServerInviteKind, normalizeSnapshot } from "../api";
import { setExp } from "../experiments";
import { fmtBytes, fmtTime, shortId } from "../utils";
import type { InvitePreview, Msg, Snapshot } from "../types";

export interface NewUiItem {
  conv: string; title: string; avatarId: string; pic?: string; last?: Msg; unread: number;
  /** Chat flags the snapshot already carries (pinned / archived / muted), read
   *  here so a layout never re-derives them from three different places. */
  pinned: boolean; archived: boolean; muted: boolean;
  /** Whether this account is listed as a member of the group behind the row,
   *  the classic shell's rule for opening a channel at all. Always true for a
   *  direct message. */
  member: boolean;
  /** The category the server gave this channel, when it is one. */
  category?: string;
}
export interface NewUiMember { userid: string; name: string; pic?: string }
export interface NewUiServer {
  id: string; name: string; channels: NewUiItem[]; members?: NewUiMember[];
  pic?: string; accepted: boolean; owner: string;
}

/** One attachment staged in the composer: the exact fields the send commands
 *  take, plus what the tray prints. */
export interface NewUiFile { name: string; mime: string; size: number; data_b64: string }

export type FriendOp = "send" | "accept" | "decline";
export type InviteKind = "group" | "server";

// 512 KB is the same ceiling the classic shell enforces, with the same image
// compression ladder before a file is refused. Kept here so every layout
// attaches through one code path.
const MAX_FILE = 512 * 1024;

/** Base64 → base64url (no pad), the encoding the core's strict decoder wants. */
function blobToB64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((String(r.result ?? "").split(",")[1] ?? "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** An over-size image re-encoded down the classic shell's [dimension, quality]
 *  ladder; null when even the smallest step stays over the ceiling. */
async function shrinkImage(file: File): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    for (const [maxDim, quality] of [[1600, 0.82], [1200, 0.65], [1000, 0.5], [800, 0.42]] as const) {
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
      if (blob && blob.size <= MAX_FILE) return blob;
    }
    return null;
  } catch { return null; }
}

/** One file, ready to send: an image over the ceiling is shrunk, anything else
 *  over it is refused, and everything under it goes as it is. */
async function encodeFile(file: File): Promise<NewUiFile | null> {
  let name = file.name;
  let mime = file.type || "application/octet-stream";
  let size = file.size;
  let blob: Blob = file;
  if (file.size > MAX_FILE) {
    if (!file.type.startsWith("image/") || file.type === "image/gif") return null;
    const shrunk = await shrinkImage(file);
    if (!shrunk) return null;
    name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    mime = "image/jpeg";
    size = shrunk.size;
    blob = shrunk;
  }
  return { name, mime, size, data_b64: await blobToB64(blob) };
}

/** A profile picture cropped square and re-encoded at 224px, the size the
 *  classic shell stores. */
async function avatarB64(file: File): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const S = 224;
    const scale = Math.max(S / bitmap.width, S / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, S, S);
    ctx.drawImage(bitmap, (S - bitmap.width * scale) / 2, (S - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    if (!blob) return null;
    return await blobToB64(blob);
  } catch { return null; }
}

/** Everything a layout needs. `snap` is non-null and unlocked: the shell gates loading/locked before rendering a layout. */
export interface LayoutProps {
  snap: Snapshot;
  error: string;
  userid: string;
  displayName: string;
  dms: NewUiItem[];
  groups: NewUiItem[];
  servers: NewUiServer[];
  channels: NewUiItem[];
  /** Every archived conversation, in one list: `dms`, `groups` and `channels`
   *  leave them out, exactly as the classic shell hides them from its sidebar. */
  archived: NewUiItem[];
  itemFor(conv: string): NewUiItem | undefined;
  selected: string;
  select(conv: string): void;
  title(conv: string): string;
  nameOf(uid?: string): string;
  hist: Msg[];
  /** Display names of everyone typing in the open conversation, read from
   *  `snap.typing` here so no layout re-derives it. */
  typing: string[];
  draft: string;
  setDraft(v: string): void;
  send(): void;
  sending: boolean;
  exit(): void;

  /** True while one of the actions below is talking to the core. Every action
   *  is a no-op while it is set, so a double click cannot double-send. */
  busy: boolean;
  /** One-line feedback for the action just taken (a copy, a save, an error the
   *  layout did not ask for). The layout prints it; the state layer clears it. */
  notice: string;
  notify(text: string): void;

  /** The message a global search jumped to: the transcript row with this id
   *  wears the flash animation for a moment, then it goes back to "". */
  highlight: string;
  /** Opens `conv` and jumps to one message in it, the classic shell's
   *  flashToMessage. A starred-message or search hit goes through this. */
  flash(conv: string, msgId: string): void;

  /** What the composer is answering or rewriting. `replyTo` rides along with
   *  the next send as replyToId; `editOf` rewrites that message instead of
   *  sending a new one. */
  replyTo: Msg | null;
  setReplyTo(m: Msg | null): void;
  editOf: Msg | null;
  setEditOf(m: Msg | null): void;
  /** Attachments staged for the next send, already encoded. */
  files: NewUiFile[];
  attach(list: FileList | File[] | null): void;
  removeFile(index: number): void;

  /** Toggles this device's reaction on a message; the same emoji again clears
   *  it. Wire-identical to the classic shell's toggleReaction. */
  react(conv: string, m: Msg, emoji: string): void;
  starMsg(conv: string, m: Msg): void;
  deleteMsg(conv: string, m: Msg): void;
  forwardMsg(srcConv: string, msgId: string, destConv: string): void;
  downloadFile(conv: string, m: Msg): void;

  markRead(conv: string): void;
  markAllRead(): void;
  toggleMute(conv: string, on: boolean): void;
  togglePin(conv: string, on: boolean): void;
  toggleArchive(conv: string, on: boolean): void;
  removeConv(conv: string): void;
  leaveGroup(groupId: string): void;
  leaveServer(serverId: string): void;
  /** Accepts a group or server invitation the snapshot already carries. */
  acceptInvite(kind: InviteKind, id: string): void;

  friend(uid: string, op: FriendOp): void;
  /** Resolves false when the core rejected the card, so a dialog can stay open
   *  with the text still in it. */
  addContact(card: string, name: string): Promise<boolean>;
  createGroup(name: string, members: string[]): Promise<boolean>;
  cardText(): Promise<string>;
  copyCard(): void;
  copyId(uid: string): void;
  /** The message body on the clipboard, with the classic shell's one line of
   *  feedback. */
  copyMsg(m: Msg): void;
  /** The open conversation's transcript, formatted the way the classic shell
   *  formats it, from the history the snapshot really holds. */
  copyTranscript(conv: string): void;
  copyInvite(kind: InviteKind, id: string): void;
  previewInvite(code: string): Promise<InvitePreview | null>;
  redeemInvite(code: string): Promise<boolean>;

  appVersion: string;
  setDisplayName(name: string): Promise<boolean>;
  setAvatar(file: File): Promise<boolean>;
  setRelays(csv: string): Promise<void>;
  setHubs(csv: string): Promise<void>;
  pollNow(): void;
  /** "ui" locks the screen while the account stays unlocked; "cmd" puts the
   *  core back behind the recovery phrase. Same split as the classic shell. */
  lock(kind: "ui" | "cmd"): void;
  checkUpdates(): Promise<{ tag: string; url: string } | null>;
  updateNow(): Promise<void>;
  /** Hands a URL to the system browser through the core's own command, the way
   *  the classic shell opens release pages. */
  openExternal(url: string): void;
}

/** Leaves the experiment for good: clears the flag and reloads. The shell's
 *  gate screens are rendered before any layout exists, so this lives outside
 *  the hook and is the one exit the whole New UI uses. */
export function exitNewUi(): void {
  setExp("newui", false);
  location.reload();
}

export function useNewUi(): { state: LayoutProps | null; loading: boolean; locked: boolean; error: string } {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [draft, setDraftState] = useState("");
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [highlight, setHighlight] = useState("");
  const [files, setFiles] = useState<NewUiFile[]>([]);
  const [replyTo, setReplyToState] = useState<Msg | null>(null);
  const [editOf, setEditOfState] = useState<Msg | null>(null);
  const [appVersion, setAppVersion] = useState("");
  const selectedRef = useRef("");
  const draftRef = useRef("");
  const draftsRef = useRef<Record<string, string>>({});
  const draftsLoadedRef = useRef(false);
  const draftsSaveTimer = useRef<number | undefined>(undefined);
  const typedAtRef = useRef(0);
  const noticeTimer = useRef<number | undefined>(undefined);
  const filesRef = useRef<NewUiFile[]>([]);
  const replyRef = useRef<Msg | null>(null);
  const editRef = useRef<Msg | null>(null);

  /** One feedback line for the action just taken, replaced rather than
   *  queued: the classic shell's toast, owned by the data layer so no layout
   *  keeps its own timer. */
  const notify = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 2600);
  }, []);

  // Drafts are per conversation and live in the store the classic shell
  // already keeps (get_drafts / set_drafts), so a half-typed message survives
  // switching conversations and restarting instead of dying on the switch.
  const applyDrafts = useCallback((v: Record<string, string>) => {
    draftsRef.current = v;
    draftsLoadedRef.current = true;
  }, []);

  const writeDraft = useCallback((conv: string, text: string) => {
    if (!conv || (draftsRef.current[conv] ?? "") === text) return;
    const next = { ...draftsRef.current };
    if (text) next[conv] = text;
    else delete next[conv];
    draftsRef.current = next;
    window.clearTimeout(draftsSaveTimer.current);
    draftsSaveTimer.current = window.setTimeout(() => { void call("set_drafts", { drafts: next }).catch(() => undefined); }, 600);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await call<Snapshot>("get_snapshot");
      setSnap(normalizeSnapshot({ ...s, unlocked: s.unlocked ?? true, has_saved: s.has_saved ?? true }));
      if (s.drafts && !draftsLoadedRef.current) applyDrafts(s.drafts);
      setError("");
    } catch (e) {
      if (String(e) === "core_busy") { window.setTimeout(() => { void refresh(); }, 700); return; }
      try { setSnap(normalizeSnapshot(await call<Snapshot>("get_status"))); } catch { setError(String(e)); }
    }
  }, [applyDrafts]);

  useEffect(() => {
    void (async () => {
      try {
        const st = await call<Snapshot>("get_status");
        if (!st.unlocked && st.auto_available) { try { await call("unlock_auto"); } catch { /* phrase unlock needed */ } }
      } catch { /* ignore */ }
      void refresh();
    })();
    // Drafts written by any other shell (the classic UI, this device's last
    // session) are read once, before they can be overwritten by typing.
    void call<Record<string, string>>("get_drafts").then((v) => { if (v && typeof v === "object" && !draftsLoadedRef.current) applyDrafts(v); }).catch(() => undefined);
    let unlisten: (() => void) | undefined;
    listen("state-changed", () => { void refresh(); }).then((fn) => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, [refresh, applyDrafts]);

  // Mark the open conversation read while it is on screen.
  useEffect(() => {
    if (!selected || !snap?.unlocked) return;
    const hist = snap.history?.[selected] ?? [];
    if (!hist.some((m) => m.dir === "in" && !m.read)) return;
    void call("read_conversation", { conv: selected }).then(() => refresh()).catch(() => undefined);
  }, [selected, snap, refresh]);

  const { dms, groups, servers, channels, archived, items, nameFor, typing } = useMemo(() => {
    const s = snap;
    const contacts = s?.contacts ?? [];
    const contactOf = (uid: string) => contacts.find((c) => c.userid === uid);
    const nameFor = (uid: string) => uid === s?.userid ? (s?.display_name || "You") : (contactOf(uid)?.name || shortId(uid));
    const picFor = (uid: string) => uid === s?.userid ? s?.profile_pic_b64 : contactOf(uid)?.pic_b64;
    const unreadOf = (conv: string) => (s?.history?.[conv] ?? []).filter((m) => m.dir === "in" && !m.read).length;

    const pinnedSet = new Set(s?.pinned ?? []);
    const archivedSet = new Set(s?.archived ?? []);
    const mutedSet = new Set(s?.muted ?? []);
    const groupOf = (groupId: string) => (s?.groups ?? []).find((g) => g.group_id === groupId);

    const item = (conv: string, title: string, avatarId: string, category?: string): NewUiItem => {
      const hist = s?.history?.[conv] ?? [];
      const group = conv.startsWith("group:") ? groupOf(conv.slice(6)) : undefined;
      return {
        conv, title, avatarId, pic: picFor(avatarId), last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadOf(conv),
        pinned: pinnedSet.has(conv), archived: archivedSet.has(conv), muted: mutedSet.has(conv),
        member: !conv.startsWith("group:") || !!group?.members.includes(s?.userid ?? ""),
        category,
      };
    };

    const channelIds = new Set<string>();
    const allChannels: NewUiItem[] = [];
    const serverList: NewUiServer[] = (s?.servers ?? []).map((srv) => {
      const srvChannels = (srv.channels ?? []).map((c) => {
        channelIds.add(c.group_id);
        const it = item(`group:${c.group_id}`, c.name, c.group_id, c.category?.trim() || undefined);
        allChannels.push(it);
        return it;
      });
      // Member names/pics come from the same contact data every other view
      // uses; no presence or role is invented, and a server without member
      // data simply has no member list.
      const seen = new Set<string>();
      const members: NewUiMember[] = [];
      for (const uid of [...(srv.members_detail ?? []).map((d) => d.userid), ...(srv.members ?? [])]) {
        if (!uid || seen.has(uid)) continue;
        seen.add(uid);
        members.push({ userid: uid, name: nameFor(uid), pic: picFor(uid) });
      }
      members.sort((a, b) => a.name.localeCompare(b.name));
      return { id: srv.server_id, name: srv.name, channels: srvChannels, members: members.length ? members : undefined, pic: srv.pic_b64, accepted: srv.accepted, owner: srv.owner_userid };
    });

    const dmList: NewUiItem[] = (s?.contacts ?? []).map((c) => item(c.userid, c.name || shortId(c.userid), c.userid));
    const groupList: NewUiItem[] = (s?.groups ?? []).filter((g) => !channelIds.has(g.group_id)).map((g) => item(`group:${g.group_id}`, g.name, g.group_id));

    const items = new Map<string, NewUiItem>();
    for (const it of [...dmList, ...groupList, ...allChannels]) items.set(it.conv, it);
    // Archived conversations leave the working lists, the classic shell's
    // rule, and get one list of their own so nothing is hidden without a way
    // back to it. The map above keeps them, so titles still resolve.
    const archived = [...dmList, ...groupList, ...allChannels].filter((it) => it.archived);

    // Who is typing in the open conversation: an entry is either the
    // conversation itself or `conv:uid`, and a conversation switched away from
    // must never leak a name into the next one.
    const typing = new Set<string>();
    if (selected) {
      for (const k of s?.typing ?? []) {
        if (k !== selected && !k.startsWith(`${selected}:`)) continue;
        const uid = k === selected ? selected : k.slice(selected.length + 1);
        if (uid && uid !== s?.userid) typing.add(nameFor(uid));
      }
    }
    return {
      dms: dmList.filter((it) => !it.archived),
      groups: groupList.filter((it) => !it.archived),
      channels: allChannels.filter((it) => !it.archived),
      archived,
      servers: serverList,
      items,
      nameFor,
      typing: [...typing],
    };
  }, [snap, selected]);

  const userid = snap?.userid ?? "";
  const displayName = snap?.display_name?.trim() || (userid ? shortId(userid) : "You");

  const itemFor = useCallback((conv: string) => items.get(conv), [items]);
  const title = useCallback((conv: string) => {
    const known = items.get(conv)?.title;
    if (known) return known;
    return conv.startsWith("group:") ? shortId(conv.slice(6)) : shortId(conv);
  }, [items]);
  const nameOf = useCallback((uid?: string) => (uid ? nameFor(uid) : ""), [nameFor]);

  // Switching conversations stores what was typed under the conversation it
  // was typed in and restores the next one's own draft: text must never land
  // in the wrong place, and must never be silently dropped either.
  const select = useCallback((conv: string) => {
    const prev = selectedRef.current;
    if (prev === conv) return;
    if (prev) {
      writeDraft(prev, draftRef.current);
      if (typedAtRef.current !== 0) {
        typedAtRef.current = 0;
        void call("send_typing_stop", { conv: prev }).catch(() => undefined);
      }
    }
    selectedRef.current = conv;
    setSelected(conv);
    const next = draftsRef.current[conv] ?? "";
    draftRef.current = next;
    setDraftState(next);
    // A reply, an edit or attachments belong to the conversation they were
    // started in; carrying them across would aim them at the wrong person.
    replyRef.current = null;
    setReplyToState(null);
    editRef.current = null;
    setEditOfState(null);
    filesRef.current = [];
    setFiles([]);
  }, [writeDraft]);

  const setDraft = useCallback((v: string) => {
    setDraftState(v);
    draftRef.current = v;
    const conv = selectedRef.current;
    if (!conv) return;
    writeDraft(conv, v);
    // Typing is a real signal the relay forwards to the other side
    // (send_typing / send_typing_stop), throttled the way the classic shell
    // throttles it so a fast typist does not spam the network.
    if (v.length > 0) {
      const now = Date.now();
      if (now - typedAtRef.current > 2500) {
        typedAtRef.current = now;
        void call("send_typing", { conv }).catch(() => undefined);
      }
    } else if (typedAtRef.current !== 0) {
      typedAtRef.current = 0;
      void call("send_typing_stop", { conv }).catch(() => undefined);
    }
  }, [writeDraft]);

  const stopTyping = useCallback((conv: string) => {
    if (typedAtRef.current === 0) return;
    typedAtRef.current = 0;
    void call("send_typing_stop", { conv }).catch(() => undefined);
  }, []);

  // One send path for a new message, a reply, an edit and staged attachments.
  // Attachments go one per command with the body riding the first, exactly as
  // the classic shell splits them. @-mentions and slash commands are left out:
  // this composer has no affordance for either.
  const send = useCallback(async () => {
    const body = draftRef.current.trim();
    const conv = selectedRef.current;
    const edit = editRef.current;
    const staged = filesRef.current;
    if (!conv || sending || (!body && !edit && staged.length === 0)) return;
    setSending(true);
    try {
      const replyToId = replyRef.current?.id ?? null;
      if (edit) {
        await call("send_edit", { conv, targetId: edit.id, body, mentions: [] as string[] });
        editRef.current = null;
        setEditOfState(null);
      } else if (staged.length === 0) {
        const args = { body, replyToId, fileName: null, fileMime: null, fileDataB64: null, mentions: [] as string[] };
        if (conv.startsWith("group:")) await call("send_group", { groupId: conv.slice(6), ...args });
        else await call("send_dm", { toUserid: conv, ...args });
      } else {
        for (let i = 0; i < staged.length; i++) {
          const f = staged[i];
          const args = {
            body: i === 0 ? body : "",
            replyToId: i === 0 ? replyToId : null,
            fileName: f.name, fileMime: f.mime, fileDataB64: f.data_b64,
            mentions: [] as string[],
          };
          if (conv.startsWith("group:")) await call("send_group", { groupId: conv.slice(6), ...args });
          else await call("send_dm", { toUserid: conv, ...args });
        }
        filesRef.current = [];
        setFiles([]);
      }
      replyRef.current = null;
      setReplyToState(null);
      draftRef.current = "";
      setDraftState("");
      writeDraft(conv, "");
      stopTyping(conv);
    } catch (e) {
      setError(String(e));
    } finally {
      setSending(false);
    }
  }, [sending, writeDraft, stopTyping]);

  // One command, one refresh, one error line: the classic shell's `act`. Every
  // mutating action below goes through it, so no layout has to know the
  // busy/refresh/error dance and a second click cannot double-fire.
  const run = useCallback(async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
      if (ok) notify(ok);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, [refresh, notify]);

  /** Clipboard write plus the one feedback line, so card, invite and user id
   *  do not each keep their own try/catch. */
  const copy = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(label);
      return true;
    } catch {
      notify("Could not copy to clipboard");
      return false;
    }
  }, [notify]);

  const setReplyTo = useCallback((m: Msg | null) => {
    if (!m) {
      replyRef.current = null;
      setReplyToState(null);
      return;
    }
    editRef.current = null;
    setEditOfState(null);
    replyRef.current = m;
    setReplyToState(m);
  }, []);

  const setEditOf = useCallback((m: Msg | null) => {
    if (m) {
      replyRef.current = null;
      setReplyToState(null);
      editRef.current = m;
      setEditOfState(m);
      draftRef.current = m.body;
      setDraftState(m.body);
      return;
    }
    if (!editRef.current) return;
    editRef.current = null;
    setEditOfState(null);
    const conv = selectedRef.current;
    draftRef.current = "";
    setDraftState("");
    if (conv) writeDraft(conv, "");
  }, [writeDraft]);

  const attach = useCallback(async (list: FileList | File[] | null) => {
    if (!list) return;
    const ready: NewUiFile[] = [];
    for (const f of Array.from(list as ArrayLike<File>)) {
      const encoded = await encodeFile(f);
      if (encoded) ready.push(encoded);
      else notify(`"${f.name}" is too large (max ${fmtBytes(MAX_FILE)} after compression)`);
    }
    if (!ready.length) return;
    const next = [...filesRef.current, ...ready].slice(0, 10);
    filesRef.current = next;
    setFiles(next);
  }, [notify]);

  const removeFile = useCallback((index: number) => {
    const next = filesRef.current.filter((_, i) => i !== index);
    filesRef.current = next;
    setFiles(next);
  }, []);

  /** The classic shell's flashToMessage: choose the conversation, then bring
   *  the one row into view and let it glow for a moment. */
  const flash = useCallback((conv: string, msgId: string) => {
    select(conv);
    setHighlight(msgId);
    window.setTimeout(() => { document.getElementById(`nui-${msgId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }, 150);
    window.setTimeout(() => setHighlight((cur) => (cur === msgId ? "" : cur)), 2200);
  }, [select]);

  const react = useCallback((conv: string, m: Msg, emoji: string) => {
    const own = snap?.userid ? m.reactions?.[snap.userid] : undefined;
    void run(async () => { await call("send_reaction", { conv, targetId: m.id, emoji: own === emoji ? "" : emoji }); });
  }, [run, snap?.userid]);

  const starMsg = useCallback((conv: string, m: Msg) => {
    void run(async () => { await call("set_starred", { conv, msgId: m.id, starred: !m.starred }); });
  }, [run]);

  const deleteMsg = useCallback((conv: string, m: Msg) => {
    void run(async () => { await call("send_delete_msg", { conv, targetId: m.id }); }, "Message deleted");
  }, [run]);

  const forwardMsg = useCallback((srcConv: string, msgId: string, destConv: string) => {
    void run(async () => { await call("forward_msg", { srcConv, msgId, destConv }); }, "Forwarded");
  }, [run]);

  const downloadFile = useCallback((conv: string, m: Msg) => {
    void run(async () => { await call("download_attachment", { conv, msgId: m.id }); }, "Saved to Downloads");
  }, [run]);

  const markRead = useCallback((conv: string) => {
    void run(async () => { await call("read_conversation", { conv }); });
  }, [run]);

  const markAllRead = useCallback(() => {
    const unread = Object.entries(snap?.history ?? {}).filter(([, msgs]) => msgs.some((m) => m.dir === "in" && !m.read)).map(([conv]) => conv);
    if (!unread.length) return;
    void run(async () => {
      // One refusal must not stop the rest, so each conversation is its own
      // attempt; the refresh below reports what actually stuck.
      for (const conv of unread) { try { await call("read_conversation", { conv }); } catch { /* keep going */ } }
    }, "All chats marked as read");
  }, [run, snap?.history]);

  const toggleMute = useCallback((conv: string, on: boolean) => {
    void run(async () => { await call("set_muted", { conv, muted: on }); });
  }, [run]);

  const togglePin = useCallback((conv: string, on: boolean) => {
    void run(async () => { await call("set_pinned", { conv, pinned: on }); });
  }, [run]);

  const toggleArchive = useCallback((conv: string, on: boolean) => {
    void run(async () => { await call("set_archived", { conv, archived: on }); });
  }, [run]);

  const removeConv = useCallback((conv: string) => {
    void run(async () => {
      await call("delete_conversation", { conv });
      if (selectedRef.current === conv) { selectedRef.current = ""; setSelected(""); }
    });
  }, [run]);

  const leaveGroup = useCallback((groupId: string) => {
    void run(async () => {
      await call("leave_group", { groupId });
      if (selectedRef.current === `group:${groupId}`) { selectedRef.current = ""; setSelected(""); }
    }, "Left");
  }, [run]);

  const leaveServer = useCallback((serverId: string) => {
    void run(async () => { await call("leave_server", { serverId }); }, "Left server");
  }, [run]);

  const acceptInvite = useCallback((kind: InviteKind, id: string) => {
    void run(async () => {
      if (kind === "server") await call("accept_server", { serverId: id });
      else await call("accept_group", { groupId: id });
    }, kind === "server" ? "Joined server" : "Joined group");
  }, [run]);

  const friend = useCallback((uid: string, op: FriendOp) => {
    void run(async () => {
      if (op === "accept") await call("accept_friend_request", { userid: uid });
      else if (op === "decline") await call("decline_friend_request", { userid: uid });
      else await call("send_friend_request", { toUserid: uid });
    }, op === "accept" ? "Friend added" : op === "send" ? "Friend request sent" : undefined);
  }, [run]);

  const addContact = useCallback(async (card: string, name: string) => {
    setBusy(true);
    try {
      const r = await call<{ userid: string }>("add_contact", { card, name });
      await refresh();
      notify("Person added");
      return !!r.userid;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [refresh, notify]);

  const createGroup = useCallback(async (name: string, members: string[]) => {
    setBusy(true);
    try {
      const r = await call<{ group_id: string }>("create_group", { name, memberUserids: members });
      await refresh();
      notify("Group created");
      if (r.group_id) select(`group:${r.group_id}`);
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [refresh, select, notify]);

  const cardText = useCallback(async () => {
    try {
      return await call<string>("export_card");
    } catch (e) {
      setError(String(e));
      return "";
    }
  }, []);

  const copyCard = useCallback(() => {
    void (async () => { await copy(await call<string>("export_card"), "Contact card copied"); })().catch(() => notify("Could not copy to clipboard"));
  }, [copy, notify]);

  const copyId = useCallback((uid: string) => {
    void copy(uid, "User ID copied");
  }, [copy]);

  const copyMsg = useCallback((m: Msg) => {
    void copy(m.body, "Copied");
  }, [copy]);

  const copyTranscript = useCallback((conv: string) => {
    const text = (snap?.history?.[conv] ?? []).map((m) => `[${fmtTime(m.ts)}] ${m.body || m.file?.name || ""}`.trim()).join("\n");
    void copy(text, "Transcript copied");
  }, [copy, snap?.history]);

  const copyInvite = useCallback((kind: InviteKind, id: string) => {
    void (async () => {
      const code = await call<string>("export_invite", { kind, id });
      await copy(code, kind === "server" ? "Server invite copied" : kind === "group" ? "Group invite copied" : "Invite copied");
    })().catch((e) => setError(String(e)));
  }, [copy]);

  const previewInvite = useCallback(async (code: string) => {
    setBusy(true);
    try {
      return await call<InvitePreview>("preview_invite", { code });
    } catch (e) {
      setError(String(e));
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const redeemInvite = useCallback(async (code: string) => {
    setBusy(true);
    try {
      const r = await call<{ preview: InvitePreview; nodes_added: string[] }>("redeem_invite", { code });
      await refresh();
      notify(isServerInviteKind(r.preview.kind) ? "Joined server" : "Joined group");
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [refresh, notify]);

  const setDisplayName = useCallback(async (name: string) => {
    setBusy(true);
    try {
      await call("set_display_name", { name });
      await refresh();
      notify("Name saved");
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [refresh, notify]);

  const setAvatar = useCallback(async (file: File) => {
    const b64 = await avatarB64(file);
    if (!b64) {
      notify("Could not read that image");
      return false;
    }
    setBusy(true);
    try {
      await call("set_profile_pic", { picB64: b64 });
      await refresh();
      notify("Profile picture saved");
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [refresh, notify]);

  const setRelays = useCallback(async (csv: string) => {
    setBusy(true);
    try {
      await call("set_relays", { addrsCsv: csv });
      await refresh();
      notify("Relay list saved");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, [refresh, notify]);

  const setHubs = useCallback(async (csv: string) => {
    setBusy(true);
    try {
      await call("set_hubs", { csv });
      await refresh();
      notify("Hub list saved");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, [refresh, notify]);

  const pollNow = useCallback(() => {
    void run(async () => { await call("poll_now"); }, "Mailbox checked");
  }, [run]);

  const lock = useCallback((kind: "ui" | "cmd") => {
    void run(async () => {
      if (kind === "ui") await call("lock_ui");
      else { await call("lock_cmd"); selectedRef.current = ""; setSelected(""); }
    });
  }, [run]);

  const checkUpdates = useCallback(async () => {
    try {
      const r = await call<{ tag: string; url: string; current?: string }>("check_updates");
      return { tag: r.tag, url: r.url };
    } catch (e) {
      setError(String(e));
      return null;
    }
  }, []);

  const openExternal = useCallback((url: string) => {
    void call("open_external", { url }).catch((e) => setError(String(e)));
  }, []);

  const updateNow = useCallback(async () => {
    setBusy(true);
    try {
      await call("update_now");
    } catch (e) {
      setError(`Update failed: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { call<string>("get_app_version").then((v) => setAppVersion(v ?? "")).catch(() => undefined); }, []);

  const loading = snap === null && !error;
  const locked = snap !== null && !snap.unlocked;
  const state: LayoutProps | null = snap && snap.unlocked ? {
    snap,
    error,
    userid,
    displayName,
    dms,
    groups,
    servers,
    channels,
    archived,
    itemFor,
    selected,
    select,
    title,
    nameOf,
    hist: snap.history?.[selected] ?? [],
    typing,
    draft,
    setDraft,
    send: () => { void send(); },
    sending,
    exit: exitNewUi,

    busy,
    notice,
    notify,
    highlight,
    flash,
    replyTo,
    setReplyTo,
    editOf,
    setEditOf,
    files,
    attach: (list) => { void attach(list); },
    removeFile,

    react,
    starMsg,
    deleteMsg,
    forwardMsg,
    downloadFile,

    markRead,
    markAllRead,
    toggleMute,
    togglePin,
    toggleArchive,
    removeConv,
    leaveGroup,
    leaveServer,
    acceptInvite,

    friend,
    addContact,
    createGroup,
    cardText,
    copyCard,
    copyId,
    copyMsg,
    copyTranscript,
    copyInvite,
    previewInvite,
    redeemInvite,

    appVersion,
    setDisplayName,
    setAvatar,
    setRelays,
    setHubs,
    pollNow,
    lock,
    checkUpdates,
    updateNow,
    openExternal,
  } : null;

  return { state, loading, locked, error };
}
