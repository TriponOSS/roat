// New UI experiment: a from-scratch app shell. It talks to the exact core
// commands the classic shell uses (get_status / get_snapshot /
// read_conversation / send_dm / send_group / listen("state-changed")) but
// draws its own plain layout, so it can be revamped in place. No window or
// titlebar APIs, so it also renders in a plain browser tab.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { call, normalizeSnapshot } from "../api";
import { Avatar } from "../components";
import { setExp } from "../experiments";
import { shortId, fmtTime, fmtListTime } from "../utils";
import type { Msg, Snapshot } from "../types";

interface Item { conv: string; title: string; avatarId: string; pic?: string; last?: Msg; unread: number }

export default function NewUiRoot() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await call<Snapshot>("get_snapshot");
      setSnap(normalizeSnapshot({ ...s, unlocked: s.unlocked ?? true, has_saved: s.has_saved ?? true }));
      setError("");
    } catch (e) {
      if (String(e) === "core_busy") { window.setTimeout(() => { void refresh(); }, 700); return; }
      try { setSnap(normalizeSnapshot(await call<Snapshot>("get_status"))); } catch { setError(String(e)); }
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const st = await call<Snapshot>("get_status");
        if (!st.unlocked && st.auto_available) { try { await call("unlock_auto"); } catch { /* phrase unlock needed */ } }
      } catch { /* ignore */ }
      void refresh();
    })();
    let unlisten: (() => void) | undefined;
    listen("state-changed", () => { void refresh(); }).then((fn) => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, [refresh]);

  // Mark the open conversation read while it is on screen.
  useEffect(() => {
    if (!selected || !snap?.unlocked) return;
    const hist = snap.history?.[selected] ?? [];
    if (!hist.some((m) => m.dir === "in" && !m.read)) return;
    void call("read_conversation", { conv: selected }).then(() => refresh()).catch(() => undefined);
  }, [selected, snap, refresh]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [selected, snap]);

  const { dms, groups, servers } = useMemo(() => {
    const s = snap;
    const channelIds = new Set<string>();
    for (const srv of s?.servers ?? []) for (const c of srv.channels ?? []) channelIds.add(c.group_id);
    const unreadOf = (conv: string) => (s?.history?.[conv] ?? []).filter((m) => m.dir === "in" && !m.read).length;
    const dmList: Item[] = (s?.contacts ?? []).map((c) => {
      const conv = c.userid;
      const hist = s?.history?.[conv] ?? [];
      return { conv, title: c.name || shortId(c.userid), avatarId: c.userid, pic: c.pic_b64, last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadOf(conv) };
    });
    const groupList: Item[] = (s?.groups ?? []).filter((g) => !channelIds.has(g.group_id)).map((g) => {
      const conv = `group:${g.group_id}`;
      const hist = s?.history?.[conv] ?? [];
      return { conv, title: g.name, avatarId: g.group_id, last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadOf(conv) };
    });
    const serverList = (s?.servers ?? []).map((srv) => ({
      id: srv.server_id,
      name: srv.name,
      channels: (srv.channels ?? []).map((c) => {
        const conv = `group:${c.group_id}`;
        const hist = s?.history?.[conv] ?? [];
        return { conv, title: c.name, avatarId: c.group_id, last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadOf(conv) };
      }),
    }));
    return { dms: dmList, groups: groupList, servers: serverList };
  }, [snap, selected]);

  if (!snap) {
    return (
      <div className="h-screen w-screen bg-[#111111] text-white flex items-center justify-center">
        <p className="text-[#8a8a8a] text-sm" aria-busy="true">Starting up...</p>
      </div>
    );
  }

  if (!snap.unlocked) {
    return (
      <div className="h-screen w-screen bg-[#111111] text-white flex flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-[#a3a3a3] m-0">This account is locked. Unlock it in the classic shell, then reopen the New UI.</p>
        <button className="btn" onClick={() => { setExp("newui", false); location.reload(); }}>Back to classic UI</button>
      </div>
    );
  }

  const nodes = snap.node_status ?? [];
  const relaysTotal = nodes.length || (snap.nodes ?? []).length;
  const relaysOk = nodes.filter((n) => n.state === "ok").length;
  const hist = snap.history?.[selected] ?? [];
  const selectedTitle = [...dms, ...groups, ...servers.flatMap((s) => s.channels)].find((i) => i.conv === selected)?.title ?? selected;
  const nameOf = (uid?: string) => {
    if (!uid) return "";
    if (uid === snap.userid) return snap.display_name || "You";
    const c = (snap.contacts ?? []).find((x) => x.userid === uid);
    return c?.name || shortId(uid);
  };

  const send = async () => {
    const body = draft.trim();
    if (!body || !selected || sending) return;
    setSending(true);
    const args = { body, replyToId: null, fileName: null, fileMime: null, fileDataB64: null, mentions: [] as string[] };
    try {
      if (selected.startsWith("group:")) await call("send_group", { groupId: selected.slice(6), ...args });
      else await call("send_dm", { toUserid: selected, ...args });
      setDraft("");
    } catch (e) {
      setError(String(e));
    } finally {
      setSending(false);
    }
  };

  const row = (it: Item) => (
    <button
      key={it.conv}
      onClick={() => setSelected(it.conv)}
      className={`w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-md transition-colors ${selected === it.conv ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"}`}
    >
      {it.pic !== undefined || !it.avatarId.startsWith("g_") ? (
        <Avatar userid={it.avatarId} picB64={it.pic} size={28} />
      ) : (
        <span className="w-7 h-7 rounded-md bg-[#262626] text-[#a3a3a3] text-xs font-semibold flex items-center justify-center shrink-0">{it.title.slice(0, 1).toUpperCase()}</span>
      )}
      <span className="flex-1 min-w-0">
        <span className="flex items-baseline gap-2">
          <span className="text-sm truncate">{it.title}</span>
          {it.last && <span className="ml-auto text-[11px] text-[#8a8a8a] shrink-0">{fmtListTime(it.last.ts)}</span>}
        </span>
        {it.last && <span className="block text-xs text-[#8a8a8a] truncate">{it.last.dir === "out" ? "You: " : ""}{it.last.deleted ? "message deleted" : it.last.file ? it.last.file.name : it.last.body}</span>}
      </span>
      {it.unread > 0 && <span className="text-[11px] font-semibold rounded-full px-1.5 py-0.5 shrink-0" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>{it.unread}</span>}
    </button>
  );

  return (
    <div className="h-screen w-screen bg-[#111111] text-white flex overflow-hidden">
      <aside className="w-80 shrink-0 border-r border-white/[0.06] flex flex-col min-h-0">
        <header className="px-4 py-3 border-b border-white/[0.06]">
          <p className="text-sm font-semibold m-0 truncate">{snap.display_name || shortId(snap.userid ?? "you")}</p>
          <p className="text-[11px] text-[#8a8a8a] m-0 font-mono truncate">{snap.userid}</p>
          <p className="text-[11px] m-0 mt-1 flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${relaysTotal && relaysOk === relaysTotal ? "bg-[#3dd68c]" : relaysOk ? "bg-[#e5b567]" : "bg-[#ff8a7a]"}`} />
            <span className="text-[#a3a3a3]">{relaysOk}/{relaysTotal} relays{snap.outbox_len ? ` · ${snap.outbox_len} queued` : ""}</span>
          </p>
        </header>
        <div className="flex-1 overflow-y-auto min-h-0 p-2 flex flex-col gap-3">
          <section className="flex flex-col gap-0.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a8a8a] px-3 m-0">Direct</p>
            {dms.length ? dms.map(row) : <p className="text-xs text-[#8a8a8a] px-3 m-0">No contacts yet.</p>}
          </section>
          {groups.length > 0 && (
            <section className="flex flex-col gap-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a8a8a] px-3 m-0">Groups</p>
              {groups.map(row)}
            </section>
          )}
          {servers.map((srv) => (
            <section key={srv.id} className="flex flex-col gap-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a8a8a] px-3 m-0 truncate">{srv.name}</p>
              {srv.channels.length ? srv.channels.map(row) : <p className="text-xs text-[#8a8a8a] px-3 m-0">No channels.</p>}
            </section>
          ))}
        </div>
        <footer className="px-3 py-2 border-t border-white/[0.06]">
          <button className="text-[11px] text-[#8a8a8a] hover:text-white" onClick={() => { setExp("newui", false); location.reload(); }}>Back to classic UI</button>
        </footer>
      </aside>

      <main className="flex-1 min-w-0 flex flex-col min-h-0">
        {!selected ? (
          <div className="flex-1 flex items-center justify-center"><p className="text-sm text-[#8a8a8a]">Pick a conversation to start reading.</p></div>
        ) : (
          <>
            <header className="px-5 py-3 border-b border-white/[0.06] shrink-0">
              <h1 className="text-base font-semibold m-0 truncate">{selectedTitle}</h1>
            </header>
            <div ref={scrollRef} className="flex-1 overflow-y-auto min-h-0 px-5 py-4 flex flex-col gap-3">
              {hist.length === 0 && <p className="text-sm text-[#8a8a8a]">No messages yet. Say hello below.</p>}
              {hist.map((m) => (
                <article key={m.id} className={`flex gap-3 ${m.dir === "out" ? "flex-row-reverse text-right" : ""}`}>
                  <span className="text-[11px] text-[#8a8a8a] font-mono w-12 shrink-0 pt-0.5">{fmtTime(m.ts)}</span>
                  <div className="min-w-0 max-w-[70%]">
                    <p className="text-[11px] text-[#a3a3a3] m-0 mb-0.5">{m.dir === "out" ? "You" : nameOf(m.from_userid)}</p>
                    <p className="text-sm m-0 whitespace-pre-wrap break-words">{m.deleted ? <span className="italic text-[#8a8a8a]">message deleted</span> : m.file ? <span className="block">[file] {m.file.name}</span> : null}{(!m.deleted && m.body) ? m.body : null}</p>
                    {!m.delivered && m.dir === "out" && <p className="text-[10px] text-[#8a8a8a] m-0 mt-0.5">sending...</p>}
                  </div>
                </article>
              ))}
            </div>
            <div className="border-t border-white/[0.06] p-3 flex gap-2 items-end shrink-0">
              <textarea
                className="field flex-1 resize-none"
                rows={2}
                placeholder={`Message ${selectedTitle}`}
                aria-label="Message"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
              />
              <button className="btn-primary" disabled={!draft.trim() || sending} onClick={() => void send()}>Send</button>
            </div>
          </>
        )}
      </main>
      {error && (
        <div role="alert" className="fixed top-3 left-1/2 -translate-x-1/2 z-50 bg-[#402020] text-[#ffb4a8] rounded-md px-4 py-2 text-sm font-semibold cursor-pointer" onClick={() => setError("")}>{error}</div>
      )}
    </div>
  );
}
