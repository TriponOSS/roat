// Bar layout: the Discord-style surface the owner asked for, drawn as a pure
// view over LayoutProps. Panes, left to right: a server rail that maps where
// something is waiting, a sidebar of direct messages, groups and server
// channels grouped by category, the reading pane with grouped message rows,
// and a member list that only appears when the snapshot actually has members
// for the open server (a sheet below lg, a column at lg and up).
import { Fragment, useMemo, useRef, useState, useEffect } from "react";
import type { JSX } from "react";
import { Avatar } from "../components";
import { FiCornerUpLeft, FiUsers, FiX } from "../icons";
import { renderMarkdown } from "../markdown";
import { dayLabel, fmtListTime, fmtTime } from "../utils";
import { Composer, FileBlock, ReactionsPills, SectionLabel, Sheet, TypingLine, UnreadBadge, copyText, relayTone, useStickToBottom } from "./parts";
import { LayoutSwitcher } from "./switcher";
import type { Msg } from "../types";
import type { LayoutProps, NewUiItem, NewUiServer } from "./state";

// Two messages from one author are one block until this much time passes.
const SAME_AUTHOR_MS = 5 * 60 * 1000;

/** One sidebar row: a DM, a group or a channel. */
function ItemRow({ it, channel, current, onSelect }: { it: NewUiItem; channel: boolean; current: boolean; onSelect: (conv: string) => void }): JSX.Element {
  const last = it.last;
  const preview = !last ? "" : `${last.dir === "out" ? "You: " : ""}${last.deleted ? "message deleted" : last.file ? last.file.name : last.body}`;
  const stamp = last ? new Date(last.ts) : undefined;
  // The badge replaces the stamp whenever something is unread, so the row
  // never carries both. The accessible name repeats title, preview, stamp and
  // count, because an aria-label replaces the row's whole text content.
  const name = [it.title, preview, last ? fmtListTime(last.ts) : "", it.unread ? `${it.unread} unread` : ""].filter(Boolean).join(", ");
  return (
    <li className="m-0">
      <button
        type="button"
        onClick={() => onSelect(it.conv)}
        aria-current={current ? "true" : undefined}
        aria-label={name}
        className={`nui-row flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors ${current ? "bg-white/[0.08] text-white" : "text-[#a3a3a3] hover:bg-white/[0.04] hover:text-white"}`}
      >
        {channel ? (
          <span aria-hidden className="w-4 shrink-0 text-center text-[15px] leading-none text-[#8a8a8a]">#</span>
        ) : (
          <Avatar name={it.title} userid={it.avatarId} size={26} picB64={it.pic} />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={`truncate text-[13px] ${it.unread > 0 ? "font-semibold text-white" : ""}`}>{it.title}</span>
            <span className="ml-auto shrink-0">
              {it.unread > 0 ? (
                <UnreadBadge count={it.unread} />
              ) : stamp ? (
                <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()} className="text-[11px] tnum text-[#8a8a8a]">{fmtListTime(stamp.getTime())}</time>
              ) : null}
            </span>
          </span>
          {last && <span className="mt-0.5 block truncate text-[11px] text-[#8a8a8a]">{preview}</span>}
        </span>
      </button>
    </li>
  );
}

/** One message row. Consecutive messages from the same author keep the row
 *  height and drop the avatar, then show the time in that same 40px gutter on
 *  hover: the block stays scannable and no width shifts between rows. */
function MessageRow({ m, grouped, own, senderId, author, pic, nameOf, copyText }: {
  m: Msg;
  grouped: boolean;
  own: boolean;
  senderId: string;
  author: string;
  pic?: string;
  nameOf: (uid?: string) => string;
  copyText: (text: string) => Promise<boolean>;
}): JSX.Element {
  const status = m.pending ? "Sending" : m.read ? "Read" : m.delivered ? "Delivered" : m.sent ? "Sent" : "Queued";
  // Sent, delivered and read differ by glyph, not only by colour, so the state
  // survives a greyscale screen or an unreadable hue.
  const glyph = m.pending ? "sending…" : m.read ? "✓✓" : m.delivered ? "✓" : m.sent ? "↑" : "queued";
  return (
    <article className={`group/row flex gap-3 rounded-md px-3 py-1 ${grouped ? "" : "mt-2"} hover:bg-white/[0.04]`}>
      <div className="flex w-10 shrink-0 justify-end">
        {grouped ? (
          <span aria-hidden className="pt-0.5 text-[10px] tnum text-[#8a8a8a] opacity-0 transition-opacity group-hover/row:opacity-100">{fmtTime(m.ts)}</span>
        ) : (
          <Avatar name={author} userid={senderId} size={40} picB64={pic} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {(!grouped || m.edited || m.starred || own) && (
          <p className="m-0 flex flex-wrap items-baseline gap-x-2">
            {!grouped && (
              <>
                <span className="text-[15px] font-semibold text-[#e8e5e0]">{author}</span>
                <time dateTime={new Date(m.ts).toISOString()} title={new Date(m.ts).toLocaleString()} className="text-[11px] tnum text-[#8a8a8a]">{fmtTime(m.ts)}</time>
              </>
            )}
            {m.edited && <span className="text-[11px] text-[#8a8a8a]">edited</span>}
            {/* Theme-aware tone, not var(--accent): the default accent is
                #e5e5e5, which disappears on the light theme's #f4f4f5. */}
            {m.starred && <span role="img" aria-label="Starred" title="Starred" className="text-[11px] text-[#d4d4d4]">★</span>}
            {own && <span role="img" aria-label={status} title={status} className={`text-[11px] ${m.read ? "text-[#3dd68c]" : "text-[#8a8a8a]"}`}>{glyph}</span>}
          </p>
        )}
        {m.reply_body && (
          <p className="m-0 flex items-center gap-1.5 text-[12px] text-[#8a8a8a]">
            <FiCornerUpLeft size={13} className="shrink-0 opacity-70" />
            <span className="shrink-0 font-medium text-[#a3a3a3]">{m.reply_from ? nameOf(m.reply_from) : "unknown sender"}</span>
            <span className="truncate">{m.reply_body}</span>
          </p>
        )}
        {m.deleted ? (
          <p className="m-0 text-[15px] italic text-[#8a8a8a]">message deleted</p>
        ) : (
          <>
            {m.file && <FileBlock file={m.file} />}
            {m.body && <div className="text-[15px] leading-relaxed break-words">{renderMarkdown(m, nameOf, copyText)}</div>}
            {m.reactions && Object.keys(m.reactions).length > 0 && <ReactionsPills reactions={m.reactions} nameOf={nameOf} />}
          </>
        )}
      </div>
    </article>
  );
}

export default function BarLayout(props: LayoutProps): JSX.Element {
  const { snap, error, userid, displayName, dms, groups, servers, channels, selected, select, title, nameOf, hist, typing, draft, setDraft, send, sending, layout, setLayout, exit } = props;
  const [scope, setScope] = useState("home");
  const [membersOpen, setMembersOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const membersToggleRef = useRef<HTMLButtonElement>(null);

  const channelConvs = useMemo(() => new Set(channels.map((c) => c.conv)), [channels]);
  const serverPics = useMemo(() => new Map((snap.servers ?? []).map((s): [string, string | undefined] => [s.server_id, s.pic_b64])), [snap]);
  const contactPics = useMemo(() => new Map((snap.contacts ?? []).map((c): [string, string | undefined] => [c.userid, c.pic_b64])), [snap]);
  const categories = useMemo(() => {
    const m = new Map<string, string | undefined>();
    for (const srv of snap.servers ?? []) for (const c of srv.channels ?? []) m.set(c.group_id, c.category?.trim() || undefined);
    return m;
  }, [snap]);

  // The rail follows the open conversation, including back to the DM list:
  // a server must never stay highlighted while a direct message is open.
  useEffect(() => {
    const srv = servers.find((s) => s.channels.some((c) => c.conv === selected));
    setScope(srv ? srv.id : "home");
  }, [selected, servers]);

  // Leaving the conversation closes a member sheet opened on a narrow window.
  useEffect(() => { setMembersOpen(false); }, [selected]);

  const scopeServer = servers.find((s) => s.id === scope);
  const activeServer = servers.find((s) => s.channels.some((c) => c.conv === selected));
  const isChannel = channelConvs.has(selected);
  const sidebarServers = scope === "home" ? servers : servers.filter((s) => s.id === scope);
  const members = activeServer?.members;

  const nodes = snap.node_status ?? [];
  const relaysTotal = nodes.length || (snap.nodes ?? []).length;
  const relaysOk = nodes.filter((n) => n.state === "ok").length;

  const picFor = (uid?: string) => (uid ? (uid === userid ? snap.profile_pic_b64 : contactPics.get(uid)) : undefined);

  // The rail is a map of where something is waiting, so a server entry counts
  // the unread messages its channels already report in the snapshot.
  const goHome = () => setScope("home");
  const goServer = (srv: NewUiServer) => {
    setScope(srv.id);
    if (srv.channels[0]) select(srv.channels[0].conv);
  };

  const lastId = hist.length ? hist[hist.length - 1].id : "";
  useStickToBottom(scrollRef, `${selected}:${lastId}`, selected);

  const scopeTitle = scopeServer ? scopeServer.name : "Direct messages";
  const scopeMeta = scopeServer
    ? `${scopeServer.channels.length} channel${scopeServer.channels.length === 1 ? "" : "s"}`
    : `${dms.length + groups.length} conversation${dms.length + groups.length === 1 ? "" : "s"}`;
  const placeholder = isChannel ? `Message #${title(selected)}` : `Message ${title(selected)}`;

  // Every rail entry is one 48px shape: the radius morph carries the hover and
  // active states, and only entries without artwork get a surface of their own.
  const railButton = (active: boolean, bare: boolean) =>
    `nui-row group relative flex h-12 w-12 shrink-0 items-center justify-center transition-[border-radius,background-color,color] ${active ? "rounded-xl bg-white/15 text-white" : "rounded-2xl hover:rounded-xl"} ${!active && !bare ? "bg-[#262626] text-[#a3a3a3] hover:bg-white/10 hover:text-white" : ""}`;
  const railPill = (active: boolean, waiting: boolean) =>
    `absolute -left-2 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-white transition-all ${active ? "h-10 opacity-100" : waiting ? "h-2 opacity-100" : "h-2 opacity-0 group-hover:opacity-100"}`;

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#111111] text-white">
      <nav aria-label="Servers" className="flex w-16 shrink-0 flex-col gap-2 border-r border-white/[0.06] px-2 py-3">
        <button type="button" onClick={goHome} aria-label="Direct messages" title="Direct messages" aria-current={scope === "home" ? "true" : undefined} className={railButton(scope === "home", false)}>
          <span aria-hidden className={railPill(scope === "home", false)} />
          {/* The app mark stands in for the home entry: the rail's first slot
              is the product itself, the rest are the servers you joined. */}
          <img src="/logo.png" alt="roat" draggable={false} className="h-11 w-11 object-contain" />
        </button>
        <span aria-hidden className="h-px w-8 shrink-0 self-center bg-white/[0.08]" />
        <ul className="m-0 flex min-h-0 flex-1 list-none flex-col items-center gap-2 overflow-y-auto p-0">
          {servers.map((srv) => {
            const unread = srv.channels.reduce((n, c) => n + c.unread, 0);
            const current = scope === srv.id;
            const pic = serverPics.get(srv.id);
            return (
              <li key={srv.id} className="m-0">
                <button
                  type="button"
                  onClick={() => goServer(srv)}
                  title={srv.name}
                  aria-label={unread ? `${srv.name}, ${unread} unread` : srv.name}
                  aria-current={current ? "true" : undefined}
                  className={railButton(current, !!pic)}
                >
                  <span aria-hidden className={railPill(current, unread > 0)} />
                  {pic ? (
                    <Avatar name={srv.name} userid={srv.id} size={48} picB64={pic} squircle />
                  ) : (
                    <span className="text-[15px] font-semibold">{srv.name.slice(0, 1).toUpperCase()}</span>
                  )}
                  {unread > 0 && (
                    <span className="absolute -bottom-0.5 -right-0.5">
                      <UnreadBadge count={unread} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <aside aria-label="Conversations" className="flex w-60 shrink-0 flex-col border-r border-white/[0.06]">
        <header className="flex h-14 shrink-0 flex-col justify-center border-b border-white/[0.06] px-3">
          {/* Not a heading: the nav below already names the region, and the
              reading pane keeps the single h1 for the open conversation. */}
          <p className="m-0 truncate text-[14px] font-semibold">{scopeTitle}</p>
          <p className="m-0 truncate text-[11px] text-[#8a8a8a]">{scopeMeta}</p>
        </header>

        <nav aria-label={scopeServer ? `${scopeServer.name} channels` : "All conversations"} className="scroll-pane flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
          <SectionLabel>Direct messages</SectionLabel>
          {dms.length === 0 ? (
            <p className="m-0 px-2 py-1 text-[11px] text-[#8a8a8a]">No contacts yet.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {dms.map((it) => <ItemRow key={it.conv} it={it} channel={false} current={selected === it.conv} onSelect={select} />)}
            </ul>
          )}

          {groups.length > 0 && (
            <>
              <SectionLabel>Groups</SectionLabel>
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {groups.map((it) => <ItemRow key={it.conv} it={it} channel={false} current={selected === it.conv} onSelect={select} />)}
              </ul>
            </>
          )}

          {sidebarServers.map((srv) => {
            // Channels keep the order the server sent them in; a new label
            // starts a category, and uncategorised channels sit above them.
            const blocks: { label?: string; items: NewUiItem[] }[] = [];
            for (const c of srv.channels) {
              const label = categories.get(c.avatarId);
              const open = blocks[blocks.length - 1];
              if (open && open.label === label) open.items.push(c);
              else blocks.push({ label, items: [c] });
            }
            return (
              <section key={srv.id} aria-label={srv.name}>
                <SectionLabel>{srv.name}</SectionLabel>
                {srv.channels.length === 0 && <p className="m-0 px-2 py-1 text-[11px] text-[#8a8a8a]">No channels yet.</p>}
                {blocks.map((block, i) => (
                  <Fragment key={block.label ?? `_${i}`}>
                    {block.label && <p className="m-0 px-2 pb-0.5 pt-1.5 text-[11px] text-[#8a8a8a]">{block.label}</p>}
                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                      {block.items.map((it) => <ItemRow key={it.conv} it={it} channel current={selected === it.conv} onSelect={select} />)}
                    </ul>
                  </Fragment>
                ))}
              </section>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-white/[0.06] px-2 py-2">
          <LayoutSwitcher layout={layout} setLayout={setLayout} exit={exit} compact />
        </div>

        <div className="flex shrink-0 items-center gap-2 border-t border-white/[0.06] px-2 py-2">
          <Avatar name={displayName} userid={userid} size={32} picB64={snap.profile_pic_b64} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-[#e8e5e0]">{displayName}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-[#8a8a8a]">
              <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${relayTone(relaysOk, relaysTotal)}`} />
              <span className="truncate">{relaysOk}/{relaysTotal} relays{snap.outbox_len ? ` · ${snap.outbox_len} queued` : ""}</span>
            </span>
          </span>
        </div>
      </aside>

      <main aria-label={selected ? `Messages in ${isChannel ? "#" : ""}${title(selected)}` : "Messages"} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!selected ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="m-0 text-[15px] font-semibold text-[#e8e5e0]">No conversation open</p>
            <p className="m-0 max-w-[40ch] text-[13px] leading-relaxed text-[#8a8a8a]">Pick a direct message, a group or a channel from the sidebar to start reading.</p>
          </div>
        ) : (
          <>
            <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-white/[0.06] px-4">
              {isChannel && <span aria-hidden className="text-[20px] font-medium leading-none text-[#8a8a8a]">#</span>}
              <h1 className="m-0 truncate text-[15px] font-semibold">{title(selected)}</h1>
              {members && <span className="ml-2 shrink-0 text-[11px] tnum text-[#8a8a8a]">{members.length} members</span>}
              {members && (
                <button
                  type="button"
                  ref={membersToggleRef}
                  onClick={() => setMembersOpen((open) => !open)}
                  aria-expanded={membersOpen}
                  aria-controls="bar-members"
                  aria-label="Members"
                  title="Members"
                  className="icon-btn ml-auto shrink-0 lg:hidden"
                >
                  <FiUsers size={18} />
                </button>
              )}
            </header>

            <div ref={scrollRef} role="log" aria-live="polite" className="scroll-pane flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-3">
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
                        <div role="separator" aria-label={dayLabel(m.ts)} className="flex items-center gap-3 px-3 py-2">
                          <span aria-hidden className="h-px flex-1 bg-white/[0.06]" />
                          <span className="text-[11px] font-semibold text-[#8a8a8a]">{dayLabel(m.ts)}</span>
                          <span aria-hidden className="h-px flex-1 bg-white/[0.06]" />
                        </div>
                      )}
                      <MessageRow
                        m={m}
                        grouped={grouped}
                        own={own}
                        senderId={senderId}
                        author={own ? displayName : nameOf(m.from_userid)}
                        pic={picFor(senderId)}
                        nameOf={nameOf}
                        copyText={copyText}
                      />
                    </Fragment>
                  );
                })
              )}
            </div>

            <TypingLine names={typing} />
            <Composer value={draft} placeholder={placeholder} sending={sending} onChange={setDraft} onSend={send} hint="Enter to send, Shift+Enter for a newline" />
          </>
        )}
      </main>

      {members && (
        <Sheet
          id="bar-members"
          label="Members"
          open={membersOpen}
          onClose={() => setMembersOpen(false)}
          toggleRef={membersToggleRef}
          className="fixed inset-y-0 right-0 z-30 w-60 shrink-0 flex-col border-l border-white/[0.06] bg-[#1a1a1a] lg:static lg:z-auto lg:flex lg:bg-transparent"
        >
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-white/[0.06] px-4">
            <h2 className="m-0 text-[11px] font-semibold text-[#8a8a8a]">Members</h2>
            <span className="ml-auto text-[11px] tnum text-[#8a8a8a]">{members.length}</span>
            <button type="button" onClick={() => setMembersOpen(false)} aria-label="Close members" className="icon-btn lg:hidden">
              <FiX size={18} />
            </button>
          </header>
          {/* Names and pictures only: the snapshot carries no presence or
              roles, and inventing them would be worse than leaving them out. */}
          <ul className="scroll-pane m-0 flex min-h-0 flex-1 list-none flex-col gap-0.5 overflow-y-auto p-2">
            {members.map((mem) => (
              <li key={mem.userid} className="nui-row flex items-center gap-2.5 rounded-md px-2 py-1.5">
                <Avatar name={mem.name} userid={mem.userid} size={28} picB64={mem.pic} />
                <span className="truncate text-[13px] text-[#d4d4d4]">{mem.name}</span>
                {mem.userid === userid && <span className="ml-auto shrink-0 text-[10px] font-semibold text-[#8a8a8a]">You</span>}
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {error && (
        <div role="alert" className="absolute left-1/2 top-3 z-40 -translate-x-1/2 rounded-md bg-[#402020] px-4 py-2 text-sm font-semibold text-[#ffb4a8]">{error}</div>
      )}
    </div>
  );
}
