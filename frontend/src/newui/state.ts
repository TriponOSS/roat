// Typed state layer for the New UI experiment. It is the only New UI file
// that talks to the core (get_status / get_snapshot / read_conversation /
// send_dm / send_group / unlock_auto) and the only one that listens for
// "state-changed", so every layout is a pure view over one LayoutProps
// object and can never drift from the commands the classic shell already
// relies on. No Tauri window or titlebar APIs: this also runs under
// `roat web` in a plain browser tab.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { call, normalizeSnapshot } from "../api";
import { expValue, setExp, setExpValue } from "../experiments";
import { shortId } from "../utils";
import { LAYOUTS, LAYOUT_KEY } from "./layouts";
import type { Msg, Snapshot } from "../types";

export type LayoutId = "bar" | "slam" | "agentic";

export interface NewUiItem { conv: string; title: string; avatarId: string; pic?: string; last?: Msg; unread: number }
export interface NewUiMember { userid: string; name: string; pic?: string }
export interface NewUiServer { id: string; name: string; channels: NewUiItem[]; members?: NewUiMember[] }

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
  layout: LayoutId;
  setLayout(id: LayoutId): void;
  exit(): void;
}

/** Leaves the experiment for good: clears the flag and reloads. The shell's
 *  gate screens are rendered before any layout exists, so this lives outside
 *  the hook and is the one exit the whole New UI uses. */
export function exitNewUi(): void {
  setExp("newui", false);
  location.reload();
}

/** The stored layout, falling back to the first registered one: a hand-edited
 *  or unknown value must never leave the shell without a layout to render. */
function readLayout(): LayoutId {
  const raw = expValue(LAYOUT_KEY, LAYOUTS[0].id);
  return LAYOUTS.some((l) => l.id === raw) ? (raw as LayoutId) : LAYOUTS[0].id;
}

export function useNewUi(): { state: LayoutProps | null; loading: boolean; locked: boolean; error: string } {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [draft, setDraftState] = useState("");
  const [sending, setSending] = useState(false);
  const [layout, setLayoutState] = useState<LayoutId>(readLayout);
  const selectedRef = useRef("");
  const draftRef = useRef("");
  const draftsRef = useRef<Record<string, string>>({});
  const draftsLoadedRef = useRef(false);
  const draftsSaveTimer = useRef<number | undefined>(undefined);
  const typedAtRef = useRef(0);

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

  const { dms, groups, servers, channels, items, nameFor, typing } = useMemo(() => {
    const s = snap;
    const contacts = s?.contacts ?? [];
    const contactOf = (uid: string) => contacts.find((c) => c.userid === uid);
    const nameFor = (uid: string) => uid === s?.userid ? (s?.display_name || "You") : (contactOf(uid)?.name || shortId(uid));
    const picFor = (uid: string) => uid === s?.userid ? s?.profile_pic_b64 : contactOf(uid)?.pic_b64;
    const unreadOf = (conv: string) => (s?.history?.[conv] ?? []).filter((m) => m.dir === "in" && !m.read).length;

    const item = (conv: string, title: string, avatarId: string): NewUiItem => {
      const hist = s?.history?.[conv] ?? [];
      return { conv, title, avatarId, pic: picFor(avatarId), last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadOf(conv) };
    };

    const channelIds = new Set<string>();
    const allChannels: NewUiItem[] = [];
    const serverList: NewUiServer[] = (s?.servers ?? []).map((srv) => {
      const srvChannels = (srv.channels ?? []).map((c) => {
        channelIds.add(c.group_id);
        const it = item(`group:${c.group_id}`, c.name, c.group_id);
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
      return { id: srv.server_id, name: srv.name, channels: srvChannels, members: members.length ? members : undefined };
    });

    const dmList: NewUiItem[] = (s?.contacts ?? []).map((c) => item(c.userid, c.name || shortId(c.userid), c.userid));
    const groupList: NewUiItem[] = (s?.groups ?? []).filter((g) => !channelIds.has(g.group_id)).map((g) => item(`group:${g.group_id}`, g.name, g.group_id));

    const items = new Map<string, NewUiItem>();
    for (const it of [...dmList, ...groupList, ...allChannels]) items.set(it.conv, it);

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
    return { dms: dmList, groups: groupList, servers: serverList, channels: allChannels, items, nameFor, typing: [...typing] };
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

  const setLayout = useCallback((id: LayoutId) => {
    setLayoutState(id);
    setExpValue(LAYOUT_KEY, id);
  }, []);

  const send = useCallback(async () => {
    const body = draftRef.current.trim();
    const conv = selectedRef.current;
    if (!body || !conv || sending) return;
    setSending(true);
    const args = { body, replyToId: null, fileName: null, fileMime: null, fileDataB64: null, mentions: [] as string[] };
    try {
      if (conv.startsWith("group:")) await call("send_group", { groupId: conv.slice(6), ...args });
      else await call("send_dm", { toUserid: conv, ...args });
      draftRef.current = "";
      setDraftState("");
      writeDraft(conv, "");
      if (typedAtRef.current !== 0) {
        typedAtRef.current = 0;
        void call("send_typing_stop", { conv }).catch(() => undefined);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setSending(false);
    }
  }, [sending, writeDraft]);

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
    layout,
    setLayout,
    exit: exitNewUi,
  } : null;

  return { state, loading, locked, error };
}
