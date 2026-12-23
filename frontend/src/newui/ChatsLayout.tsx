// Chats layout: the one New UI surface. WhatsApp Web's three panes (an icon
// rail, a chat list, a transcript, plus contact details on wide windows) in
// the monochrome language of the rest of the app: hairline dividers, one white
// accent, no colour besides avatars. A pure view over LayoutProps, so every
// command still lives in state.ts.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { JSX, ReactNode } from "react";
import { Avatar } from "../components";
import { FiArchive, FiBell, FiChevronDown, FiChevronRight, FiCornerUpLeft, FiCopy, FiGear, FiInfo, FiLock, FiPin, FiPlus, FiSearch, FiUserPlus, FiUsers, FiX } from "../icons";
import { renderMarkdown } from "../markdown";
import { dayLabel, fmtListTime, fmtTime } from "../utils";
import {
  AttachTray, Composer, ConversationActions, FileBlock, LabelValue, ProfileCard, ReactionsPills, ReplyBanner, RowActions,
  Sheet, Toast, TypingLine, UnreadBadge, copyText, relayTone, useStickToBottom,
} from "./parts";
import { AppMenu, RelayList, Surfaces, firstOpenChannel, useCommandShortcut, type SurfaceState } from "./panels";
import type { Msg } from "../types";
import type { LayoutProps, NewUiItem, NewUiServer } from "./state";

// Two messages from one author are one block until this much time passes.
const SAME_AUTHOR_MS = 5 * 60 * 1000;

/** The chat list's one-axis filter. `archived` is a filter rather than a
 *  separate collapsible list: the classic shell's archive is one click away,
 *  and every filter is the same shape. */
type Filter = "all" | "unread" | "groups" | "archived";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "groups", label: "Groups" },
  { id: "archived", label: "Archived" },
];

function previewOf(it: NewUiItem): string {
  const last = it.last;
  if (!last) return "";
  const body = last.deleted ? "message deleted" : last.file ? last.file.name : last.body;
  return `${last.dir === "out" ? "You: " : ""}${body}`;
}

/** One row of the chat list: a direct message, a group or a channel. The
 *  unread badge replaces the stamp so a row never carries both. */
function ChatRow({ it, current, channel, onSelect }: { it: NewUiItem; current: boolean; channel: boolean; onSelect: (conv: string) => void }): JSX.Element {
  const last = it.last;
  const preview = previewOf(it);
  const stamp = last ? last.ts : undefined;
  const name = [it.title, it.pinned ? "pinned" : "", it.muted ? "muted" : "", preview, last ? fmtListTime(last.ts) : "", it.unread ? `${it.unread} unread` : ""].filter(Boolean).join(", ");
  return (
    <li className="m-0">
      <button
        type="button"
        onClick={() => onSelect(it.conv)}
        aria-current={current ? "true" : undefined}
        aria-label={name}
        className={`nui-row flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${current ? "bg-white/[0.07]" : "hover:bg-white/[0.04]"}`}
      >
        {channel ? (
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.04] text-[16px] leading-none text-[#8a8a8a]">#</span>
        ) : (
          <Avatar name={it.title} userid={it.avatarId} size={44} picB64={it.pic} squircle />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={`min-w-0 truncate text-[13.5px] ${it.unread > 0 ? "font-semibold text-white" : "font-medium text-[#e8e5e0]"}`}>{it.title}</span>
            {it.pinned && <span aria-hidden title="Pinned" className="shrink-0 text-[#8a8a8a]"><FiPin size={11} /></span>}
            {it.muted && <span aria-hidden title="Muted" className="shrink-0 text-[#8a8a8a] opacity-70"><FiBell size={11} /></span>}
            <span className="ml-auto shrink-0 text-[10.5px] tnum text-[#8a8a8a]">
              {stamp ? <time dateTime={new Date(stamp).toISOString()} title={new Date(stamp).toLocaleString()}>{fmtListTime(stamp)}</time> : null}
            </span>
          </span>
          <span className="mt-1 flex items-center gap-2">
            <span className={`min-w-0 flex-1 truncate text-[12px] ${it.unread > 0 ? "text-[#d4d4d4]" : "text-[#8a8a8a]"}`}>{preview || (channel ? "No messages yet" : "Say hello")}</span>
            {it.unread > 0 && <UnreadBadge count={it.unread} />}
          </span>
        </span>
      </button>
    </li>
  );
}

/** One message, as a bubble: incoming on the left, own on the right, the
 *  author and avatar only on the first row of a block. The action strip is the
 *  classic shell's, revealed on hover or keyboard focus. */
function Bubble({ m, grouped, own, senderId, author, pic, flash, onForward, p }: {
  m: Msg;
  grouped: boolean;
  own: boolean;
  senderId: string;
  author: string;
  pic?: string;
  flash: boolean;
  onForward: (m: Msg) => void;
  p: LayoutProps;
}): JSX.Element {
  const nameOf = p.nameOf;
  const status = m.pending ? "Sending" : m.read ? "Read" : m.delivered ? "Delivered" : m.sent ? "Sent" : "Queued";
  // Glyph as well as colour, so the state survives a greyscale screen.
  const glyph = m.pending ? "sending…" : m.read ? "✓✓" : m.delivered ? "✓" : m.sent ? "↑" : "queued";
  return (
    <article
      id={`nui-${m.id}`}
      className={`group/row relative flex items-start gap-2 px-2 ${grouped ? "mt-0.5" : "mt-3"} ${own ? "justify-end" : "justify-start"} ${flash ? "msg-flash rounded-xl" : ""}`}
    >
      {!own && (
        <span className="w-8 shrink-0 pt-1">
          {!grouped && <Avatar name={author} userid={senderId} size={32} picB64={pic} />}
        </span>
      )}
      <div className="relative min-w-0 max-w-[min(34rem,78%)]">
        <div className={`rounded-2xl px-3 py-2 ${own ? "nui-bubble-own rounded-br-md" : "nui-bubble-in rounded-bl-md"}`}>
          {!grouped && !own && <p className="m-0 mb-1 text-[12px] font-semibold text-[#d4d4d4]">{author}</p>}
          {m.reply_body && (
            <div className="mb-1.5 rounded-md bg-white/[0.05] px-2 py-1">
              <p className="m-0 truncate text-[11px] font-semibold text-[#d4d4d4]">{m.reply_from ? nameOf(m.reply_from) : "unknown sender"}</p>
              <p className="m-0 truncate text-[11px] text-[#8a8a8a]">{m.reply_body}</p>
            </div>
          )}
          {m.deleted ? (
            <p className="m-0 text-[14px] italic text-[#8a8a8a]">message deleted</p>
          ) : (
            <>
              {m.file && <FileBlock file={m.file} onDownload={() => p.downloadFile(p.selected, m)} />}
              {m.body && <div className="text-[14.5px] leading-relaxed break-words">{renderMarkdown(m, nameOf, copyText)}</div>}
              {m.reactions && Object.keys(m.reactions).length > 0 && <ReactionsPills reactions={m.reactions} nameOf={nameOf} />}
            </>
          )}
          <div className="mt-1 flex items-center justify-end gap-1.5 text-[10.5px] leading-none tnum text-[#8a8a8a]">
            {m.edited && <span>edited</span>}
            {m.starred && <span role="img" aria-label="Starred" title="Starred" className="text-[#d4d4d4]">★</span>}
            <time dateTime={new Date(m.ts).toISOString()} title={new Date(m.ts).toLocaleString()}>{fmtTime(m.ts)}</time>
            {own && <span role="img" aria-label={status} title={status} className={m.read ? "text-[#3dd68c]" : ""}>{glyph}</span>}
          </div>
        </div>
        <div className={`absolute -top-3 z-10 hidden group-hover/row:block group-focus-within/row:block ${own ? "right-1" : "left-1"}`}>
          <RowActions
            m={m}
            own={own}
            busy={p.busy}
            onReact={(em) => p.react(p.selected, m, em)}
            onReply={() => p.setReplyTo(m)}
            onForward={() => onForward(m)}
            onCopy={() => void copyText(m.body).then((ok) => p.notify(ok ? "Copied" : "Could not copy to clipboard"))}
            onStar={() => p.starMsg(p.selected, m)}
            onEdit={() => p.setEditOf(m)}
            onDelete={() => p.deleteMsg(p.selected, m)}
            onDownload={() => p.downloadFile(p.selected, m)}
          />
        </div>
      </div>
    </article>
  );
}

/** One quick action, drawn as the artwork tile the owner pointed at: a
 *  gradient surface with a single large glyph, a label and a line of context.
 *  Only used in the empty transcript, where there is nothing else to read. */
function ActionCard({ label, sub, art, icon, onClick }: { label: string; sub: string; art: string; icon: ReactNode; onClick: () => void }): JSX.Element {
  return (
    <button type="button" onClick={onClick} className="group flex min-w-0 flex-col text-left">
      <span className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-xl" style={{ background: art }}>
        <span aria-hidden className="text-white/75 transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none">{icon}</span>
      </span>
      <span className="mt-2.5 block truncate text-[13px] font-semibold text-[#e8e5e0]">{label}</span>
      <span className="mt-0.5 block truncate text-[11px] text-[#8a8a8a]">{sub}</span>
    </button>
  );
}

/** One channel in the server view: Discord-density row, the hash gutter, and
 *  the two real actions that belong to a channel (copy its invite, open its
 *  details) on hover or keyboard focus. A channel this account cannot open is
 *  a report, not a button. */
function ChannelRow({ it, current, onSelect, onInvite, onDetails }: {
  it: NewUiItem;
  current: boolean;
  onSelect: () => void;
  onInvite: () => void;
  onDetails: () => void;
}): JSX.Element {
  const name = [it.title, it.member ? "" : "not a member", it.unread ? `${it.unread} unread` : ""].filter(Boolean).join(", ");
  return (
    <li className="chan-row relative m-0">
      <button
        type="button"
        onClick={onSelect}
        disabled={!it.member}
        aria-current={current ? "true" : undefined}
        aria-label={name}
        title={it.member ? it.title : "You're not a member of this channel"}
        className={`nui-row flex h-8 w-full items-center gap-1 rounded-md pl-1.5 pr-16 text-left transition-colors disabled:cursor-default disabled:opacity-50 ${current ? "bg-white/[0.08] text-white" : "text-[#a3a3a3] hover:bg-white/[0.04] hover:text-[#d4d4d4]"}`}
      >
        <span aria-hidden className="w-5 shrink-0 text-center text-[15px] leading-none text-[#8a8a8a]">#</span>
        <span className={`min-w-0 flex-1 truncate text-[13px] ${it.unread > 0 ? "font-semibold text-white" : ""}`}>{it.title}</span>
        {!it.member && <span aria-hidden title="Not a member" className="shrink-0 text-[#8a8a8a]"><FiLock size={12} /></span>}
        {it.unread > 0 && <UnreadBadge count={it.unread} />}
      </button>
      <span className="chan-actions absolute right-0.5 top-1/2 -translate-y-1/2 items-center gap-0.5">
        <button type="button" onClick={onInvite} aria-label={`Copy invite for ${it.title}`} title="Copy channel invite" className="icon-btn !h-6 !w-6"><FiUserPlus size={14} /></button>
        <button type="button" onClick={onDetails} aria-label={`Details for ${it.title}`} title="Channel details" className="icon-btn !h-6 !w-6"><FiInfo size={14} /></button>
      </span>
    </li>
  );
}

/** The account card, floating in the bottom inset of both sidebars. One
 *  component so the left chat list and the right details pane cannot drift;
 *  the avatar badge is the same relay tone the status line reports. */
function AccountCard({ displayName, userid, picB64, relaysOk, relaysTotal, queued, onCard, onSettings }: {
  displayName: string;
  userid: string;
  picB64?: string;
  relaysOk: number;
  relaysTotal: number;
  queued: number;
  onCard: () => void;
  onSettings: () => void;
}): JSX.Element {
  return (
    <div className="nui-account flex items-center gap-1 rounded-xl p-2 ring-1 ring-white/[0.06]">
      <button type="button" onClick={onCard} aria-label="My contact card" title="My contact card" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-0.5 text-left">
        <span className="relative shrink-0">
          <Avatar name={displayName} userid={userid} size={34} picB64={picB64} squircle />
          <span aria-hidden className={`nui-account-dot absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ${relayTone(relaysOk, relaysTotal)}`} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold text-[#e8e5e0]">{displayName}</span>
          <span className="block truncate text-[10.5px] text-[#8a8a8a]">{relaysOk}/{relaysTotal} relays{queued ? ` · ${queued} queued` : ""}</span>
        </span>
      </button>
      <button type="button" onClick={onSettings} aria-label="Settings" title="Settings" className="icon-btn !h-8 !w-8">
        <FiGear size={17} />
      </button>
    </div>
  );
}

export default function ChatsLayout(props: LayoutProps): JSX.Element {
  const {
    snap, error, userid, displayName, dms, groups, servers, channels, archived, selected, select, title,
    nameOf, hist, typing, draft, setDraft, send, sending, busy, notice, highlight,
    replyTo, setReplyTo, editOf, setEditOf, files, attach, removeFile, exit,
  } = props;
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [serverView, setServerView] = useState<string | null>(null);
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [surface, setSurface] = useState<SurfaceState>({ id: null });
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const detailsToggleRef = useRef<HTMLButtonElement>(null);
  useCommandShortcut(() => setSurface({ id: "search" }));

  const channelConvs = useMemo(() => new Set(channels.map((c) => c.conv)), [channels]);
  const contactPics = useMemo(() => new Map((snap.contacts ?? []).map((c): [string, string | undefined] => [c.userid, c.pic_b64])), [snap]);

  // The list follows the open conversation into its server, so a channel is
  // never highlighted while the list shows another workspace.
  const activeServer = servers.find((s) => s.channels.some((c) => c.conv === selected));
  useEffect(() => {
    setServerView(activeServer?.id ?? null);
  }, [activeServer?.id]);
  useEffect(() => { setDetailsOpen(false); }, [selected]);

  const scopeServer = serverView ? servers.find((s) => s.id === serverView) : undefined;
  const viewingServer = !!scopeServer;
  const isChannel = channelConvs.has(selected);
  const members = activeServer?.members;

  const nodes = snap.node_status ?? [];
  const configured = snap.nodes ?? [];
  const relaysTotal = nodes.length || configured.length;
  const relaysOk = nodes.filter((n) => n.state === "ok").length;
  const unreadTotal = [...dms, ...groups].reduce((n, it) => n + it.unread, 0);
  const chatCount = dms.length + groups.length;

  const picFor = (uid?: string) => (uid ? (uid === userid ? snap.profile_pic_b64 : contactPics.get(uid)) : undefined);

  const contact = selected && !selected.startsWith("group:") ? (snap.contacts ?? []).find((c) => c.userid === selected) : undefined;
  const group = selected?.startsWith("group:") ? (snap.groups ?? []).find((g) => `group:${g.group_id}` === selected) : undefined;
  const request = !contact && !group && selected ? (snap.friend_requests ?? []).find((r) => r.userid === selected) : undefined;
  const sel = props.itemFor(selected);
  const joinable = !!group && !group.accepted;

  const person = contact
    ? { userid: contact.userid, name: contact.name || contact.userid, picB64: contact.pic_b64, contact }
    : request
      ? { userid: request.userid, name: request.name || request.userid, picB64: request.pic_b64, request }
      : { userid, name: displayName, picB64: snap.profile_pic_b64, self: { senderKeyId: snap.sender_key_id, deviceKeyId: snap.recipient_key_id, authMode: snap.auth_mode, relays: relaysTotal } };

  // The transcript sticks to the newest message only while the reader is
  // already at the bottom (shared with the other panes' behaviour).
  const lastId = hist.length ? hist[hist.length - 1].id : "";
  useStickToBottom(scrollRef, `${selected}:${lastId}`, selected);

  const goHome = () => { setServerView(null); setFilter("all"); };
  const goServer = (srv: NewUiServer) => {
    setServerView(srv.id);
    setQuery("");
    const first = firstOpenChannel(srv);
    if (first) select(first.conv);
  };
  const openSurface = (id: SurfaceState["id"]) => setSurface({ id });

  // Local filtering: the list's own search narrows what the snapshot already
  // holds and never calls the core; Ctrl+K stays the account-wide search.
  const q = query.trim().toLowerCase();
  const matches = (it: NewUiItem) => !q || `${it.title} ${previewOf(it)}`.toLowerCase().includes(q);
  // Servers live in the rail, not in this list: their channels are reachable
  // from their rail entry and from the account-wide search.
  const unarchived = useMemo(() => [...dms, ...groups], [dms, groups]);
  const pinnedItems = useMemo(() => unarchived.filter((it) => it.pinned && matches(it)), [unarchived, q]);
  const visible = useMemo(() => {
    switch (filter) {
      case "unread": return unarchived.filter((it) => it.unread > 0 && matches(it)).sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0));
      case "groups": return groups.filter(matches);
      case "archived": return archived.filter(matches);
      default: return unarchived.filter(matches);
    }
    // matches reads q, which is derived from query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unarchived, groups, archived, filter, q, query]);

  const withoutPinned = (list: NewUiItem[]) => (filter === "all" ? list.filter((it) => !it.pinned) : list);
  const matching = (list: NewUiItem[]) => withoutPinned(list.filter(matches));

  const sectionLabel = "m-0 px-2.5 pb-1 pt-3 text-[11px] font-semibold text-[#8a8a8a]";
  const railButton = (active: boolean) =>
    `relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${active ? "bg-white/10 text-white" : "text-[#8a8a8a] hover:bg-white/[0.06] hover:text-white"}`;

  const listRows = (items: NewUiItem[]) => (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {items.map((it) => <ChatRow key={it.conv} it={it} channel={channelConvs.has(it.conv)} current={selected === it.conv} onSelect={select} />)}
    </ul>
  );

  const emptyLine = (text: string) => <p className="m-0 px-2.5 py-2 text-[12px] leading-relaxed text-[#8a8a8a]">{text}</p>;

  const searchButton = (
    <button type="button" onClick={() => setSurface({ id: "search" })} aria-label="Search everything" title="Search everything (Ctrl+K)" className="icon-btn">
      <FiSearch size={18} />
    </button>
  );

  return (
    <div className="nui-shell flex h-screen w-screen overflow-hidden text-white">
      <nav aria-label="Primary" className="hidden w-[68px] shrink-0 flex-col items-center gap-1 border-r border-white/[0.06] px-3 py-3 md:flex">
        <button type="button" onClick={goHome} aria-label="All chats" title="All chats" aria-current={!viewingServer && filter === "all" ? "true" : undefined} className={railButton(!viewingServer && filter === "all")}>
          <img src="/logo.png" alt="" draggable={false} className="h-8 w-8 object-contain" />
        </button>
        <button type="button" onClick={() => { setServerView(null); setFilter("archived"); }} aria-label={`Archived${archived.length ? `, ${archived.length}` : ""}`} title="Archived" aria-current={!viewingServer && filter === "archived" ? "true" : undefined} className={railButton(!viewingServer && filter === "archived")}>
          <FiArchive size={20} />
        </button>
        <button type="button" onClick={() => setSurface({ id: "search" })} aria-label="Search" title="Search (Ctrl+K)" className={railButton(false)}>
          <FiSearch size={20} />
        </button>
        <span aria-hidden className="my-1 h-px w-7 shrink-0 self-center bg-white/[0.08]" />
        <ul className="m-0 flex min-h-0 flex-1 list-none flex-col items-center gap-1.5 overflow-y-auto p-0">
          {servers.map((srv) => {
            const unread = srv.channels.reduce((n, c) => n + c.unread, 0);
            const current = serverView === srv.id;
            return (
              <li key={srv.id} className="m-0">
                <button
                  type="button"
                  onClick={() => goServer(srv)}
                  title={srv.name}
                  aria-label={[srv.name, unread ? `${unread} unread` : "", srv.accepted ? "" : "invite not accepted"].filter(Boolean).join(", ")}
                  aria-current={current ? "true" : undefined}
                  className={railButton(current)}
                >
                  {srv.pic ? (
                    <Avatar name={srv.name} userid={srv.id} size={36} picB64={srv.pic} squircle />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] text-[13px] font-semibold text-[#d4d4d4]">{srv.name.slice(0, 1).toUpperCase()}</span>
                  )}
                  {unread > 0 && <span className="absolute -bottom-0.5 -right-0.5"><UnreadBadge count={unread} /></span>}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <aside aria-label="Chats" className={`nui-list-pane ${selected ? "hidden" : "flex"} w-full shrink-0 flex-col border-r border-white/[0.06] md:flex md:w-[344px]`}>
        <header className="shrink-0 px-4 pb-3 pt-4">
          <div className="flex items-center gap-1.5">
            {scopeServer && (
              <button type="button" onClick={() => setServerView(null)} aria-label="All chats" title="All chats" className="icon-btn">
                <FiCornerUpLeft size={17} />
              </button>
            )}
            <h2 className={`m-0 min-w-0 flex-1 truncate font-display font-semibold leading-none tracking-[-0.01em] ${scopeServer ? "text-[16px]" : "text-[22px]"}`}>
              {scopeServer ? scopeServer.name : "Chats"}
            </h2>
            {!scopeServer && <span className="shrink-0 text-[11px] tnum text-[#8a8a8a]">{chatCount}{unreadTotal ? ` · ${unreadTotal} new` : ""}</span>}
            <span className="flex shrink-0 items-center gap-1">
              {!scopeServer && (
                <button type="button" onClick={() => searchRef.current?.focus()} aria-label="Search chats" title="Search chats" className="icon-btn">
                  <FiSearch size={17} />
                </button>
              )}
              {scopeServer && (
                <button type="button" onClick={() => props.copyInvite("server", scopeServer.id)} aria-label="Copy server invite" title="Copy server invite" className="icon-btn">
                  <FiUserPlus size={17} />
                </button>
              )}
              <AppMenu p={props} onOpen={openSurface} />
              {!scopeServer && (
                <button type="button" onClick={() => openSurface("add")} className="nui-primary btn-primary !h-8 !rounded-lg !px-2.5 !py-0 !text-[12px] shadow-sm" title="Start a new chat">
                  <FiPlus size={14} /> New chat
                </button>
              )}
            </span>
          </div>
          {!scopeServer && (
            <>
              <div role="group" aria-label="Filter chats" className="nui-segment mt-3 flex items-center gap-0.5 overflow-x-auto rounded-full p-0.5">
                {FILTERS.map((f) => {
                  const count = f.id === "unread" ? unreadTotal : f.id === "archived" ? archived.length : 0;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={filter === f.id}
                      onClick={() => setFilter(f.id)}
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${filter === f.id ? "nui-pill-on bg-[#e5e5e5] text-[#111111]" : "text-[#a3a3a3] hover:text-white"}`}
                    >
                      {f.label}{count > 0 ? <span className="ml-1 tnum opacity-70">{count}</span> : null}
                    </button>
                  );
                })}
              </div>
              <div className="relative mt-2">
                <FiSearch size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8a8a8a]" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search chats"
                  placeholder="Search chats"
                  className="nui-field field !h-9 !rounded-full !pl-9 !pr-3 !text-[13px] placeholder:text-[#8a8a8a]"
                />
                {query && (
                  <button type="button" onClick={() => setQuery("")} aria-label="Clear search" title="Clear search" className="absolute right-0.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#8a8a8a] hover:bg-white/[0.06] hover:text-white">
                    <FiX size={15} />
                  </button>
                )}
              </div>
            </>
          )}
          {scopeServer && (
            <p className="m-0 mt-1.5 text-[11px] text-[#8a8a8a]">
              {scopeServer.channels.length} channel{scopeServer.channels.length === 1 ? "" : "s"}
              {scopeServer.members ? ` · ${scopeServer.members.length} members` : ""}
            </p>
          )}
        </header>

        <nav aria-label={scopeServer ? `${scopeServer.name} channels` : "Conversations"} className="scroll-pane min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {scopeServer ? (
            <>
              {!scopeServer.accepted && (
                <div className="px-1 pb-2">
                  <button type="button" className="btn-primary w-full justify-center !py-1.5 !text-[12px]" disabled={busy} onClick={() => props.acceptInvite("server", scopeServer.id)}>Join server</button>
                </div>
              )}
              {(() => {
                const live = scopeServer.channels.filter((c) => !c.archived && matches(c));
                const blocks: { label?: string; items: NewUiItem[] }[] = [];
                for (const c of live) {
                  const open = blocks[blocks.length - 1];
                  if (open && open.label === c.category) open.items.push(c);
                  else blocks.push({ label: c.category, items: [c] });
                }
                if (blocks.length === 0) return emptyLine("No channels match.");
                return blocks.map((block, i) => {
                  const key = `${scopeServer.id}:${block.label ?? `_${i}`}`;
                  const open = !collapsedCats[key];
                  return (
                    <section key={key} className="mt-1 first:mt-0">
                      {block.label && (
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => setCollapsedCats((prev) => ({ ...prev, [key]: !prev[key] }))}
                          className="flex h-7 w-full items-center gap-0.5 rounded-md px-1 text-left text-[11.5px] font-semibold text-[#8a8a8a] transition-colors hover:text-white"
                        >
                          <span aria-hidden>{open ? <FiChevronDown size={14} /> : <FiChevronRight size={14} />}</span>
                          <span className="min-w-0 truncate">{block.label}</span>
                        </button>
                      )}
                      {open && (
                        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                          {block.items.map((it) => (
                            <ChannelRow
                              key={it.conv}
                              it={it}
                              current={selected === it.conv}
                              onSelect={() => select(it.conv)}
                              onInvite={() => props.copyInvite("group", it.conv.slice(6))}
                              onDetails={() => { select(it.conv); setDetailsOpen(true); }}
                            />
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                });
              })()}
            </>
          ) : filter === "all" ? (
            <>
              {pinnedItems.length > 0 && (
                <>
                  <p className={sectionLabel}>Pinned</p>
                  {listRows(pinnedItems)}
                </>
              )}
              <p className={sectionLabel}>Direct messages</p>
              {matching(dms).length ? listRows(matching(dms)) : emptyLine(q ? "No matches." : "No contacts yet. Add someone with a contact card.")}
              {groups.length > 0 && (
                <>
                  <p className={sectionLabel}>Groups</p>
                  {listRows(matching(groups))}
                </>
              )}
            </>
          ) : (
            <>
              <p className={sectionLabel}>{filter === "unread" ? "Unread" : filter === "groups" ? "Groups" : "Archived"}</p>
              {visible.length ? (
                listRows(visible)
              ) : emptyLine(
                filter === "unread" ? "Everything is read." : filter === "groups" ? "No groups yet." : "The archive is empty.",
              )}
            </>
          )}
        </nav>

        <div className="shrink-0 p-2">
          <AccountCard displayName={displayName} userid={userid} picB64={snap.profile_pic_b64} relaysOk={relaysOk} relaysTotal={relaysTotal} queued={snap.outbox_len ?? 0} onCard={() => openSurface("card")} onSettings={() => openSurface("settings")} />
        </div>
      </aside>

      <main aria-label={selected ? `Messages in ${isChannel ? "#" : ""}${title(selected)}` : "Messages"} className={`${selected ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 flex-col transition-[margin] duration-200 motion-reduce:transition-none md:flex ${detailsOpen ? "lg:mr-[300px]" : ""}`}>
        {error && <p role="alert" className="m-0 shrink-0 bg-[#402020] px-5 py-1.5 text-[12px] font-semibold text-[#ffb4a8]">{error}</p>}
        {!selected ? (
          <div className="scroll-pane flex flex-1 flex-col justify-center overflow-y-auto px-6 py-10 md:px-10">
            <div className="mx-auto w-full max-w-[680px]">
              <h1 className="m-0 font-display text-[26px] font-semibold leading-tight tracking-[-0.01em]">Start a conversation</h1>
              <p className="m-0 mt-1.5 max-w-[46ch] text-[13px] leading-relaxed text-[#8a8a8a]">
                Message a contact, open a group, or join a server with an invite. Everything is end-to-end sealed and carried by your relays.
              </p>
              <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
                <ActionCard label="New chat" sub="Message a contact" art="linear-gradient(135deg, #2b3a4a, #10161d)" icon={<FiUserPlus size={40} />} onClick={() => openSurface("add")} />
                <ActionCard label="New group" sub="A few people at once" art="linear-gradient(135deg, #3a3324, #17140f)" icon={<FiUsers size={40} />} onClick={() => openSurface("group")} />
                <ActionCard label="Join invite" sub="Group or server" art="linear-gradient(135deg, #223536, #0f1617)" icon={<FiPlus size={40} />} onClick={() => openSurface("invite")} />
                <ActionCard label="My card" sub="Share your contact" art="linear-gradient(135deg, #3a2c2a, #161110)" icon={<FiCopy size={40} />} onClick={() => openSurface("card")} />
              </div>
              <div className="mt-8">
                <button type="button" onClick={() => void copyText(userid).then((ok) => props.notify(ok ? "User ID copied" : "Could not copy to clipboard"))} className="btn-ghost !px-0 !text-[12px]">
                  <FiCopy size={14} /> Copy my user ID
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <header className="flex h-16 shrink-0 items-center gap-2.5 border-b border-white/[0.06] px-3 md:px-4">
              <button type="button" onClick={() => select("")} aria-label="Back to chats" title="Back to chats" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#8a8a8a] transition-colors hover:bg-[#262626] hover:text-white md:hidden">
                <FiCornerUpLeft size={18} />
              </button>
              {isChannel ? (
                <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-[16px] text-[#8a8a8a]">#</span>
              ) : (
                <Avatar name={group?.name ?? title(selected)} userid={group?.group_id ?? (contact?.userid ?? selected)} size={36} picB64={contact?.pic_b64 ?? request?.pic_b64} squircle />
              )}
              <div className="min-w-0 flex-1">
                <h1 className="m-0 truncate text-[15px] font-semibold text-[#e8e5e0]">{title(selected)}</h1>
                <p className="m-0 truncate text-[11px] text-[#8a8a8a]">
                  {joinable
                    ? "invite not accepted"
                    : group
                      ? `${members?.length ?? group.members.length} member${(members?.length ?? group.members.length) === 1 ? "" : "s"}${isChannel && activeServer ? ` · ${activeServer.name}` : ""}`
                      : "direct message"}
                </p>
              </div>
              {joinable && (
                <button type="button" className="btn-primary !h-8 shrink-0 !rounded-lg !px-3 !py-0 !text-[12px]" disabled={busy} onClick={() => props.acceptInvite("group", group!.group_id)}>
                  {isChannel ? "Join channel" : "Join group"}
                </button>
              )}
              {searchButton}
              <AppMenu p={props} onOpen={openSurface} />
              <button
                type="button"
                ref={detailsToggleRef}
                onClick={() => setDetailsOpen((open) => !open)}
                aria-expanded={detailsOpen}
                aria-controls="chats-details"
                aria-label="Details"
                title="Details"
                className="icon-btn"
              >
                <FiInfo size={18} />
              </button>
            </header>

            <div ref={scrollRef} role="log" aria-live="polite" className="scroll-pane flex min-h-0 flex-1 flex-col overflow-y-auto py-2">
              {hist.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
                  <p className="m-0 text-[15px] font-semibold text-[#e8e5e0]">No messages yet</p>
                  <p className="m-0 max-w-[40ch] text-[13px] leading-relaxed text-[#8a8a8a]">Say hello below and {isChannel ? "this channel" : "this conversation"} starts here.</p>
                </div>
              ) : (
                hist.map((m, i) => {
                  const prev = hist[i - 1];
                  const newDay = !prev || dayLabel(prev.ts) !== dayLabel(m.ts);
                  const own = m.dir === "out";
                  const senderId = own ? userid : m.from_userid ?? "";
                  const prevSender = prev ? (prev.dir === "out" ? userid : prev.from_userid ?? "") : "";
                  const grouped = !!prev && !newDay && !m.reply_to && prevSender === senderId && m.ts - prev.ts < SAME_AUTHOR_MS;
                  return (
                    <Fragment key={m.id}>
                      {newDay && (
                        <div role="separator" aria-label={dayLabel(m.ts)} className="my-3 flex items-center justify-center px-3">
                          <span className="rounded-full bg-white/[0.04] px-3 py-1 text-[10.5px] font-semibold text-[#8a8a8a]">{dayLabel(m.ts)}</span>
                        </div>
                      )}
                      <Bubble
                        m={m}
                        grouped={grouped}
                        own={own}
                        senderId={senderId}
                        author={own ? displayName : nameOf(m.from_userid)}
                        pic={picFor(senderId)}
                        flash={highlight === m.id}
                        onForward={(msg) => setSurface({ id: "forward", forward: { conv: selected, msgId: msg.id } })}
                        p={props}
                      />
                    </Fragment>
                  );
                })
              )}
            </div>

            {replyTo && <ReplyBanner label={`Replying to ${nameOf(replyTo.from_userid)}`} body={replyTo.body || replyTo.file?.name || ""} onCancel={() => setReplyTo(null)} />}
            {editOf && <ReplyBanner label="Editing message" body={editOf.body} onCancel={() => setEditOf(null)} />}
            <AttachTray files={files} onRemove={removeFile} />
            <TypingLine names={typing} inset="px-5" />
            <Composer
              value={draft}
              placeholder={joinable ? (isChannel ? "Join the channel to message it" : "Join the group to message it") : isChannel ? `Message #${title(selected)}` : `Message ${title(selected)}`}
              disabled={joinable}
              sending={sending}
              onChange={setDraft}
              onSend={send}
              onAttach={(list) => attach(list)}
              meta={files.length ? `${files.length} attached` : undefined}
            />
          </>
        )}
      </main>

      {selected && (
        <Sheet
          id="chats-details"
          label="Details"
          open={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          toggleRef={detailsToggleRef}
          className="fixed inset-y-0 right-0 z-30 w-[300px] shrink-0 flex-col border-l border-white/[0.06] bg-[#1a1a1a] shadow-2xl"
        >
          <header className="flex h-16 shrink-0 items-center gap-2 border-b border-white/[0.06] px-4">
            <h2 className="m-0 min-w-0 flex-1 truncate text-[13px] font-semibold">{group ? (isChannel ? "Channel info" : "Group info") : "Contact info"}</h2>
            <button type="button" onClick={() => setDetailsOpen(false)} aria-label="Close details" className="icon-btn">
              <FiX size={18} />
            </button>
          </header>
          <div className="scroll-pane min-h-0 flex-1 overflow-y-auto">
            <section className="border-b border-white/[0.06] py-3">
              {group ? (
                <div className="flex flex-col items-center gap-1 px-3">
                  <Avatar name={group.name} userid={group.group_id} size={64} squircle />
                  <p className="m-0 mt-1 text-center text-[14px] font-semibold text-[#e8e5e0]">{group.name}</p>
                  <p className="m-0 text-center text-[11px] text-[#8a8a8a]">{members?.length ?? group.members.length} members{isChannel && activeServer ? ` · ${activeServer.name}` : ""}</p>
                  {joinable && (
                    <button type="button" className="btn-primary mt-2 w-full justify-center !py-1.5 !text-[12px]" disabled={busy} onClick={() => props.acceptInvite("group", group.group_id)}>
                      {isChannel ? "Join channel" : "Join group"}
                    </button>
                  )}
                </div>
              ) : (
                <ProfileCard
                  person={person}
                  badge={
                    contact?.pending ? (
                      <span className="text-[11px] font-semibold text-[#e5b567]">friend request sent · pending</span>
                    ) : request ? (
                      <span className="text-[11px] font-semibold text-[#e5b567]">wants to connect</span>
                    ) : contact ? (
                      <span className="text-[11px] text-[#8a8a8a]">contact</span>
                    ) : (
                      <span className="text-[11px] text-[#8a8a8a]">this is you</span>
                    )
                  }
                  actions={
                    request ? (
                      <>
                        <button type="button" className="btn-primary" disabled={busy} onClick={() => props.friend(request.userid, "accept")}>Accept request</button>
                        <button type="button" className="btn" disabled={busy} onClick={() => props.friend(request.userid, "decline")}>Decline</button>
                      </>
                    ) : contact ? (
                      <>
                        <button type="button" className="btn" onClick={() => props.copyId(contact.userid)}>Copy user ID</button>
                        {contact.pending && <button type="button" className="btn" disabled={busy} onClick={() => props.friend(contact.userid, "send")}>Resend friend request</button>}
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn" onClick={() => props.copyId(userid)}>Copy user ID</button>
                        <button type="button" className="btn" onClick={() => props.copyCard()}>Copy contact card</button>
                      </>
                    )
                  }
                />
              )}
            </section>

            <section className="border-b border-white/[0.06] px-2 py-2">
              <p className="m-0 px-2 pb-1 pt-1 text-[11px] font-semibold text-[#8a8a8a]">Conversation</p>
              <dl className="m-0 px-1">
                <LabelValue label="kind" value={activeServer ? `channel in ${activeServer.name}` : group ? (isChannel ? "channel" : "group") : "direct message"} divider />
                <LabelValue label="lines" value={String(hist.length)} mono divider />
                {group && <LabelValue label="owner" value={group.owner_userid === userid ? "you" : nameOf(group.owner_userid)} divider />}
              </dl>
              <div className="mt-2">
                <ConversationActions
                  pinned={!!sel?.pinned}
                  archived={!!sel?.archived}
                  muted={!!sel?.muted}
                  busy={busy}
                  invite={group ? { label: isChannel ? "Copy channel invite" : "Copy group invite", run: () => props.copyInvite("group", group.group_id) } : activeServer ? { label: "Copy server invite", run: () => props.copyInvite("server", activeServer.id) } : undefined}
                  leave={group ? { label: isChannel ? "Leave channel" : "Leave group", run: () => props.leaveGroup(group.group_id) } : activeServer ? { label: "Leave server", run: () => props.leaveServer(activeServer.id) } : undefined}
                  onPin={() => props.togglePin(selected, !sel?.pinned)}
                  onArchive={() => props.toggleArchive(selected, !sel?.archived)}
                  onMute={() => props.toggleMute(selected, !sel?.muted)}
                  onRead={() => props.markRead(selected)}
                  onCopyTranscript={hist.length ? () => props.copyTranscript(selected) : undefined}
                  onDelete={() => props.removeConv(selected)}
                />
              </div>
            </section>

            {members && (
              <section className="border-b border-white/[0.06] px-2 py-2">
                <p className="m-0 px-2 pb-1 pt-1 text-[11px] font-semibold text-[#8a8a8a]">Members</p>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {members.map((mem) => (
                    <li key={mem.userid} className="nui-row flex items-center gap-2.5 rounded-md px-2 py-1">
                      <Avatar name={mem.name} userid={mem.userid} size={24} picB64={mem.pic} squircle />
                      <span className="min-w-0 flex-1 truncate text-[12px] text-[#d4d4d4]">{mem.name}</span>
                      {mem.userid === userid && <span className="shrink-0 text-[11px] font-semibold text-[#8a8a8a]">You</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="px-2 py-2">
              <p className="m-0 px-2 pb-1 pt-1 text-[11px] font-semibold text-[#8a8a8a]">Relays</p>
              <div className="px-1">
                <RelayList nodes={nodes} configured={configured} />
              </div>
              <div className="px-1 pt-2">
                <button type="button" className="btn-ghost w-full justify-start !px-1 !text-[12px]" onClick={exit}>
                  <FiCornerUpLeft size={15} /> Open the classic shell
                </button>
              </div>
            </section>
          </div>
          <div className="shrink-0 p-2">
            <AccountCard displayName={displayName} userid={userid} picB64={snap.profile_pic_b64} relaysOk={relaysOk} relaysTotal={relaysTotal} queued={snap.outbox_len ?? 0} onCard={() => openSurface("card")} onSettings={() => openSurface("settings")} />
          </div>
        </Sheet>
      )}

      <Surfaces p={props} state={surface} onOpen={openSurface} onClose={() => setSurface({ id: null })} />
      <Toast notice={notice} />
    </div>
  );
}
