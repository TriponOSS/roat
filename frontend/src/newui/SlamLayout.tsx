// Slam layout: the account wearing Slack's navigation language. A 260px
// workspace rail (header, sectioned rows, identity footer) beside a channel
// pane that groups consecutive messages under day separators, with a details
// pane for the open conversation. Every datum and action arrives through
// LayoutProps; transcript leaves come from ./parts so all three layouts draw
// the same rows, badges and composer.
import { Fragment, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { Avatar } from "../components";
import { FiCornerUpLeft, FiInfo, FiMessage, FiX, makeIcon } from "../icons";
import { renderMarkdown } from "../markdown";
import type { Msg } from "../types";
import { dayLabel, fmtListTime, fmtTime, shortId } from "../utils";
import { Composer, FileBlock, LabelValue, ReactionsPills, SectionLabel, Sheet, TypingLine, UnreadBadge, avatarPics, copyText, relayTone, useStickToBottom } from "./parts";
import type { LayoutProps, NewUiItem, NewUiMember } from "./state";
import { LayoutSwitcher } from "./switcher";

const Chevron = makeIcon(ArrowDown01Icon);

// Two messages from one author are one block until this much time passes.
const SAME_AUTHOR_MS = 5 * 60 * 1000;
const DOT: Record<string, string> = { ok: "bg-[#3dd68c]", err: "bg-[#ff8a7a]", pending: "bg-[#e5b567]", unknown: "bg-[#8a8a8a]" };

/** One rail row. Slack's treatment: unread bolds the title and adds the badge,
 *  the last message is a muted second line, channels carry a hash. */
function RailRow({ item, channel, current, onSelect }: { item: NewUiItem; channel: boolean; current: boolean; onSelect: (conv: string) => void }): JSX.Element {
  const last = item.last;
  const preview = !last ? "" : `${last.dir === "out" ? "You: " : ""}${last.deleted ? "message deleted" : last.file ? last.file.name : last.body}`;
  const stamp = last ? new Date(last.ts) : undefined;
  // The badge and the stamp share one slot, so the row never crowds; the
  // accessible name still carries the preview, the stamp and the count,
  // because an aria-label replaces the row's whole text content.
  const name = [item.title, preview, last ? fmtListTime(last.ts) : "", item.unread ? `${item.unread} unread` : ""].filter(Boolean).join(", ");
  return (
    <li className="m-0">
      <button
        type="button"
        onClick={() => onSelect(item.conv)}
        aria-current={current ? "true" : undefined}
        aria-label={name}
        className={`nui-row flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${current ? "bg-white/10" : "hover:bg-white/[0.05]"}`}
      >
        {channel ? (
          <span aria-hidden className="w-4 shrink-0 text-center text-[15px] leading-none text-[#8a8a8a]">#</span>
        ) : (
          <Avatar name={item.title} userid={item.avatarId} size={26} picB64={item.pic} />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={`truncate text-[13px] ${item.unread > 0 ? "font-semibold text-white" : "text-[#d4d4d4]"}`}>{item.title}</span>
            <span className="ml-auto shrink-0">
              {item.unread > 0 ? (
                <UnreadBadge count={item.unread} />
              ) : stamp ? (
                <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()} className="text-[11px] tnum text-[#8a8a8a]">{fmtListTime(stamp.getTime())}</time>
              ) : null}
            </span>
          </span>
          {last && <span className="mt-0.5 block truncate text-[12px] text-[#8a8a8a]">{preview}</span>}
        </span>
      </button>
    </li>
  );
}

/** One message row. Grouping repeats Slack's shape: the first message of a
 *  block carries avatar, name and time; later ones keep the row height and
 *  show the time in the same gutter. */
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
  const stamp = new Date(m.ts);
  return (
    <article className={`group/row -mx-2 flex gap-3 rounded-md px-2 py-0.5 hover:bg-white/[0.03] ${grouped ? "" : "mt-3"}`}>
      <div className="flex w-[52px] shrink-0 justify-end">
        {grouped ? (
          <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()} className="whitespace-nowrap pt-0.5 text-[11px] tnum text-[#8a8a8a] group-hover/row:text-[#d4d4d4]">
            {fmtTime(m.ts)}
          </time>
        ) : (
          <Avatar name={author} userid={senderId} size={36} picB64={pic} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!grouped && (
          <p className="m-0 flex flex-wrap items-baseline gap-x-2">
            <span className="text-[15px] font-semibold text-[#e8e5e0]">{author}</span>
            <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()} className="text-[11px] tnum text-[#8a8a8a]">{fmtTime(m.ts)}</time>
            {m.edited && <span className="text-[11px] text-[#8a8a8a]">(edited)</span>}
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
        {own && !m.delivered && <p className="m-0 mt-0.5 text-[11px] text-[#8a8a8a]">{m.pending ? "queued" : "sending..."}</p>}
      </div>
    </article>
  );
}

export default function SlamLayout(props: LayoutProps): JSX.Element {
  const {
    snap, error, userid, displayName, dms, groups, servers, channels, selected, select, title,
    nameOf, hist, typing, draft, setDraft, send, sending, layout, setLayout, exit,
  } = props;
  const [accountOpen, setAccountOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const railToggleRef = useRef<HTMLButtonElement>(null);
  const detailsToggleRef = useRef<HTMLButtonElement>(null);

  const nodes = snap.node_status ?? [];
  const relaysTotal = nodes.length || (snap.nodes ?? []).length;
  const relaysOk = nodes.filter((n) => n.state === "ok").length;
  const queued = snap.outbox_len ?? 0;

  // One deduped union of every conversation kind, so the account-wide count
  // never double-counts a channel that arrives through both lists.
  const unreadTotal = useMemo(() => {
    const seen = new Set<string>();
    let total = 0;
    for (const i of [...dms, ...groups, ...servers.flatMap((s) => s.channels), ...channels]) {
      if (seen.has(i.conv)) continue;
      seen.add(i.conv);
      total += i.unread;
    }
    return total;
  }, [dms, groups, servers, channels]);

  // Profile pictures the snapshot already carries, so grouping never guesses.
  const pics = useMemo(() => avatarPics(snap), [snap]);
  const picOf = (uid?: string) => (uid ? pics.get(uid) : undefined);

  // Members come from whoever actually lists them: the server, or the group.
  const members = useMemo<NewUiMember[] | null>(() => {
    if (!selected) return null;
    const srv = servers.find((s) => s.channels.some((c) => c.conv === selected));
    if (srv?.members?.length) return srv.members.map((m) => ({ userid: m.userid, name: m.name, pic: m.pic }));
    if (!selected.startsWith("group:")) return null;
    const g = (snap.groups ?? []).find((x) => `group:${x.group_id}` === selected);
    if (!g?.members?.length) return null;
    return g.members.map((uid) => ({ userid: uid, name: nameOf(uid), pic: picOf(uid) }));
  }, [selected, servers, snap.groups, nameOf, pics]);

  // A direct message has no member list, but the contact record still carries
  // the details the pane is for.
  const contact = selected && !selected.startsWith("group:") ? (snap.contacts ?? []).find((c) => c.userid === selected) : undefined;

  const selTitle = selected ? title(selected) : "";
  const isChannel = useMemo(() => new Set(channels.map((c) => c.conv)).has(selected), [channels, selected]);

  // Conversation-scoped facts only: relay health is app-global and belongs in
  // the footer, once.
  const facts: string[] = [];
  if (members) facts.push(`${members.length} member${members.length === 1 ? "" : "s"}`);
  if (queued) facts.push(`${queued} queued`);

  const lastId = hist.length ? hist[hist.length - 1].id : "";
  useStickToBottom(scrollRef, `${selected}:${lastId}`, selected);

  // A sheet opened on a narrow window closes when the conversation changes.
  useEffect(() => { setDetailsOpen(false); setRailOpen(false); }, [selected]);

  const railToggle = (
    <button
      type="button"
      ref={railToggleRef}
      onClick={() => setRailOpen(true)}
      aria-expanded={railOpen}
      aria-controls="slam-rail"
      aria-label="Conversations"
      title="Conversations"
      className="icon-btn lg:hidden"
    >
      <FiMessage size={18} />
    </button>
  );

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#111111] text-white">
      <Sheet
        id="slam-rail"
        label="Workspace"
        open={railOpen}
        onClose={() => setRailOpen(false)}
        toggleRef={railToggleRef}
        className="fixed inset-y-0 left-0 z-30 w-[260px] shrink-0 flex-col bg-[#1a1a1a] lg:static lg:z-auto lg:flex"
      >
        <header className="shrink-0 border-b border-white/[0.06] px-2 py-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-expanded={accountOpen}
              aria-controls="slam-account"
              onClick={() => setAccountOpen((v) => !v)}
              className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05]"
            >
              <span className="flex items-center gap-2">
                <img src="/logo.png" alt="" width={20} height={20} className="h-5 w-5 shrink-0" />
                <span className="font-display text-[15px] font-semibold">roat</span>
                <Chevron size={16} className={`ml-auto shrink-0 text-[#8a8a8a] transition-transform ${accountOpen ? "rotate-180" : ""}`} />
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-[#a3a3a3]">{displayName || shortId(userid)}</span>
            </button>
            <button type="button" onClick={() => setRailOpen(false)} aria-label="Close conversations" className="icon-btn lg:hidden">
              <FiX size={18} />
            </button>
          </div>
          {accountOpen && (
            <dl id="slam-account" className="m-0 mt-1.5 flex flex-col gap-1.5 rounded-md bg-white/[0.04] px-2.5 py-2">
              <LabelValue label="Signed in as" value={shortId(userid)} mono />
              {queued > 0 && <LabelValue label="Outbox" value={`${queued} queued`} />}
              {unreadTotal > 0 && <LabelValue label="Unread" value={String(unreadTotal)} />}
              {relaysTotal === 0 && <p className="m-0 text-[11px] text-[#8a8a8a]">No relay configured. Set one up in Settings &gt; Network.</p>}
            </dl>
          )}
        </header>

        <nav aria-label="Conversations" className="scroll-pane min-h-0 flex-1 overflow-y-auto px-2 py-1">
          {dms.length === 0 && groups.length === 0 && servers.length === 0 ? (
            <div className="px-2 py-8 text-center">
              <p className="m-0 text-[13px] font-semibold text-[#d4d4d4]">No conversations yet</p>
              <p className="m-0 mt-1.5 text-[12px] text-[#8a8a8a]">Contacts you add, groups you join and servers you enter show up in this rail.</p>
            </div>
          ) : (
            <>
              <SectionLabel>Direct messages</SectionLabel>
              {dms.length === 0 ? (
                <p className="m-0 px-2 py-1 text-[11px] text-[#8a8a8a]">No contacts yet.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {dms.map((it) => <RailRow key={it.conv} item={it} channel={false} current={it.conv === selected} onSelect={select} />)}
                </ul>
              )}
              {groups.length > 0 && (
                <>
                  <SectionLabel>Groups</SectionLabel>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {groups.map((it) => <RailRow key={it.conv} item={it} channel={false} current={it.conv === selected} onSelect={select} />)}
                  </ul>
                </>
              )}
              {servers.map((srv) => (
                <section key={srv.id}>
                  <SectionLabel>{srv.name}</SectionLabel>
                  {srv.channels.length === 0 ? (
                    <p className="m-0 px-2 py-1 text-[11px] text-[#8a8a8a]">No channels yet.</p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                      {srv.channels.map((it) => <RailRow key={it.conv} item={it} channel current={it.conv === selected} onSelect={select} />)}
                    </ul>
                  )}
                </section>
              ))}
            </>
          )}
        </nav>

        <footer className="flex shrink-0 flex-col gap-2 border-t border-white/[0.06] px-2 py-2">
          <div className="flex items-center gap-2 px-1">
            <Avatar name={displayName} userid={userid} size={28} picB64={snap.profile_pic_b64} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold">{displayName || "You"}</span>
              <span className="flex items-center gap-1.5 text-[11px] text-[#8a8a8a]">
                <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${relayTone(relaysOk, relaysTotal)}`} />
                <span className="truncate">{relaysTotal ? `${relaysOk}/${relaysTotal} relays` : "No relay configured"}</span>
              </span>
            </span>
            <span className="shrink-0 font-mono text-[11px] text-[#8a8a8a]">{shortId(userid)}</span>
          </div>
          {/* The switcher carries the one exit affordance; the rail supplies
              the chrome it sits in. */}
          <div className="px-1">
            <LayoutSwitcher layout={layout} setLayout={setLayout} exit={exit} compact />
          </div>
        </footer>
      </Sheet>

      <main aria-label={selected ? `Messages in ${isChannel ? "#" : ""}${selTitle}` : "Messages"} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {error && <p role="alert" className="m-0 shrink-0 bg-[#402020] px-5 py-1.5 text-[12px] font-semibold text-[#ffb4a8]">{error}</p>}
        {!selected ? (
          <div className="flex flex-1 flex-col">
            <div className="flex shrink-0 items-center px-2 py-2">{railToggle}</div>
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
              <p className="m-0 text-[15px] font-semibold text-[#e8e5e0]">No conversation open</p>
              <p className="m-0 max-w-[40ch] text-[13px] leading-relaxed text-[#8a8a8a]">Pick a direct message, a group or a channel from the rail to read it here.</p>
            </div>
          </div>
        ) : (
          <>
            <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-white/[0.06] px-4">
              <span className="lg:hidden">{railToggle}</span>
              {isChannel && <span aria-hidden className="text-[20px] font-medium leading-none text-[#8a8a8a]">#</span>}
              <h1 className="m-0 truncate text-[15px] font-semibold">{selTitle}</h1>
              {facts.length > 0 && <span className="ml-2 shrink-0 text-[11px] tnum text-[#8a8a8a]">{facts.join(" · ")}</span>}
              {(members || contact) && (
                <button
                  type="button"
                  ref={detailsToggleRef}
                  onClick={() => setDetailsOpen((open) => !open)}
                  aria-expanded={detailsOpen}
                  aria-controls="slam-details"
                  aria-label="Details"
                  title="Details"
                  className="icon-btn ml-auto shrink-0 lg:hidden"
                >
                  <FiInfo size={18} />
                </button>
              )}
            </header>

            <div ref={scrollRef} role="log" aria-live="polite" className="scroll-pane flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3">
              {hist.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
                  <p className="m-0 text-[15px] font-semibold text-[#e8e5e0]">No messages yet</p>
                  <p className="m-0 max-w-[40ch] text-[13px] leading-relaxed text-[#8a8a8a]">Say hello below and this conversation starts here.</p>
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
                        <div role="separator" aria-label={dayLabel(m.ts)} className="flex items-center gap-3 px-2 py-2">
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
                        pic={picOf(senderId)}
                        nameOf={nameOf}
                        copyText={copyText}
                      />
                    </Fragment>
                  );
                })
              )}
            </div>

            <TypingLine names={typing} inset="px-4" />
            <Composer
              value={draft}
              placeholder={`Message ${isChannel ? "#" : ""}${selTitle}`}
              sending={sending}
              onChange={setDraft}
              onSend={send}
              hint="Enter to send, Shift+Enter for a newline"
            />
          </>
        )}
      </main>

      {selected && (members || contact) && (
        <Sheet
          id="slam-details"
          label="Details"
          open={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          toggleRef={detailsToggleRef}
          className="fixed inset-y-0 right-0 z-30 w-64 shrink-0 flex-col border-l border-white/[0.06] bg-[#1a1a1a] lg:static lg:z-auto lg:flex lg:bg-transparent"
        >
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-white/[0.06] px-4">
            <h2 className="m-0 min-w-0 truncate text-[13px] font-semibold">{selTitle}</h2>
            {members && <span className="ml-auto shrink-0 text-[11px] tnum text-[#8a8a8a]">{members.length}</span>}
            <button type="button" onClick={() => setDetailsOpen(false)} aria-label="Close details" className="icon-btn lg:hidden">
              <FiX size={18} />
            </button>
          </header>
          <div className="scroll-pane min-h-0 flex-1 overflow-y-auto p-2">
            {members && (
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {members.map((mem) => (
                  <li key={mem.userid} className="nui-row flex items-center gap-2.5 rounded-md px-2 py-1.5">
                    <Avatar name={mem.name} userid={mem.userid} size={28} picB64={mem.pic} />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-[#d4d4d4]">{mem.name}</span>
                    {mem.userid === userid && <span className="shrink-0 text-[11px] font-semibold text-[#8a8a8a]">You</span>}
                  </li>
                ))}
              </ul>
            )}
            {contact && (
              <div className="flex flex-col gap-1 px-2 py-2">
                <div className="flex items-center gap-2.5">
                  <Avatar name={contact.name} userid={contact.userid} size={28} picB64={contact.pic_b64} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-[#d4d4d4]">{contact.name || shortId(contact.userid)}</span>
                </div>
                <p className="m-0 truncate font-mono text-[11px] text-[#8a8a8a]">{shortId(contact.userid)}</p>
                <p className="m-0 flex items-center gap-1.5 text-[11px] text-[#8a8a8a]">
                  <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[contact.pending ? "pending" : contact.relay_state ?? "unknown"] ?? DOT.unknown}`} />
                  <span className="truncate">{contact.relay_addr || "no relay address"}</span>
                  <span className="shrink-0">{contact.pending ? "invite pending" : contact.relay_state ?? "unknown"}</span>
                </p>
                {contact.recipient_key_id && <p className="m-0 truncate font-mono text-[11px] text-[#8a8a8a]">key {shortId(contact.recipient_key_id)}</p>}
              </div>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
