// Agentic layout: a coding-ADE reading of the same account. A thin session
// rail, a transcript pane that prints each message as timestamp + speaker +
// body with metadata chips for the fields the message really carries, an
// inspector for conversation, contact, group, relay and runtime facts, and a
// prompt-style command bar. Rows, badges, pills, attachments, the composer and
// the stick-to-bottom rule come from ./parts so all three layouts read as one
// product; the harness feel comes from density, hairlines and mono metadata,
// never from invented agent state.
import { Fragment, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import { Avatar } from "../components";
import { FiInfo, FiMessage, FiX } from "../icons";
import { renderMarkdown } from "../markdown";
import type { Msg } from "../types";
import { dayLabel, fmtListTime, fmtTime, shortId } from "../utils";
import { Composer, FileBlock, LabelValue, ReactionsPills, SectionLabel, Sheet, TypingLine, UnreadBadge, avatarPics, copyText, useStickToBottom } from "./parts";
import type { LayoutProps, NewUiItem, NewUiMember } from "./state";
import { LayoutSwitcher } from "./switcher";

// A coloured dot beside a session reads as "agent working" unless the row says
// what it means, so every dot carries its relay word in the row's name.
const RELAY_WORD: Record<string, string> = {
  ok: "relay reachable",
  err: "relay unreachable",
  pending: "invite pending",
  unknown: "relay state unknown",
};
const RELAY_DOT: Record<string, string> = { ok: "bg-[#3dd68c]", err: "bg-[#ff8a7a]", pending: "bg-[#e5b567]", unknown: "bg-[#8a8a8a]" };

// Metadata chips stay one shape: hairline border, mono, no fill, so a row of
// them reads as one strip of facts.
const CHIP = "rounded border border-white/[0.08] px-1.5 py-0.5 font-mono text-[11px] text-[#a3a3a3]";

/** One inspector block: heading plus its rows. */
function Section({ heading, children }: { heading: string; children: ReactNode }): JSX.Element {
  return (
    <section className="border-b border-white/[0.06] px-3 py-2.5">
      <h2 className="m-0 mb-1.5 text-[11px] font-semibold text-[#8a8a8a]">{heading}</h2>
      {children}
    </section>
  );
}

/** One session row: relay state word, channel or person marker, title, last
 *  activity or unread count. */
function SessionRow({ item, channel, active, relay, onSelect }: { item: NewUiItem; channel: boolean; active: boolean; relay: string; onSelect: (conv: string) => void }): JSX.Element {
  const word = RELAY_WORD[relay] ?? RELAY_WORD.unknown;
  const last = item.last;
  const stamp = last ? new Date(last.ts) : undefined;
  const preview = !last ? "" : `${last.dir === "out" ? "You: " : ""}${last.deleted ? "message deleted" : last.file ? last.file.name : last.body}`;
  // The badge and the stamp share one slot, so the row never crowds; the
  // accessible name carries the whole row, because an aria-label replaces its
  // text content.
  const name = [item.title, word, preview, last ? fmtListTime(last.ts) : "", item.unread ? `${item.unread} unread` : ""].filter(Boolean).join(", ");
  return (
    <li className="m-0">
      <button
        type="button"
        onClick={() => onSelect(item.conv)}
        aria-current={active ? "true" : undefined}
        aria-label={name}
        className={`nui-row flex w-full items-center gap-2 rounded px-2 py-1 text-left transition-colors ${active ? "bg-white/10" : "hover:bg-white/[0.05]"}`}
      >
        <span aria-hidden title={word} className={`h-1.5 w-1.5 shrink-0 rounded-full ${RELAY_DOT[relay] ?? RELAY_DOT.unknown}`} />
        {channel ? (
          <span aria-hidden className="w-5 shrink-0 text-center text-[15px] leading-none text-[#8a8a8a]">#</span>
        ) : (
          <Avatar name={item.title} userid={item.avatarId} size={20} picB64={item.pic} />
        )}
        <span className={`min-w-0 flex-1 truncate text-[12px] ${item.unread > 0 ? "font-semibold text-white" : "text-[#d4d4d4]"}`}>{item.title}</span>
        <span className="shrink-0">
          {item.unread > 0 ? (
            <UnreadBadge count={item.unread} />
          ) : stamp ? (
            <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()} className="font-mono text-[11px] tnum text-[#8a8a8a]">{fmtListTime(stamp.getTime())}</time>
          ) : null}
        </span>
      </button>
    </li>
  );
}

/** One transcript line: mono stamp, speaker, body, then the metadata the
 *  message actually carries. */
function Line({ m, own, me, nameOf, copyText }: {
  m: Msg;
  own: boolean;
  me: string;
  nameOf: (uid?: string) => string;
  copyText: (text: string) => Promise<boolean>;
}): JSX.Element {
  const chips: string[] = [];
  if (m.pending) chips.push("queued");
  else if (own && m.sent === false) chips.push("unsent");
  else if (own && !m.delivered) chips.push("sending");
  if (own && m.read_by?.length) chips.push(`read by ${m.read_by.length}`);
  else if (own && m.delivered) chips.push(m.read ? "read" : "delivered");
  if (m.edited) chips.push("edited");
  if (m.starred) chips.push("starred");
  if (m.forward_from) chips.push(`forwarded from ${nameOf(m.forward_from)}`);
  if (m.mentions?.length) chips.push(m.mentions.includes(me) ? "mentions you" : `mentions ${m.mentions.length}`);
  const stamp = new Date(m.ts);
  return (
    <article className="grid grid-cols-[58px_1fr] gap-2 border-b border-white/[0.05] py-1.5">
      <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()} className="whitespace-nowrap pt-0.5 text-right font-mono text-[11px] tnum text-[#8a8a8a]">
        {fmtTime(m.ts)}
      </time>
      <div className="min-w-0">
        <p className="m-0 text-[13px] font-semibold">
          <span className="text-[#e8e5e0]">{own ? "You" : nameOf(m.from_userid)}</span>
        </p>
        {m.reply_body && (
          <p className="m-0 mt-1 border-l-2 border-white/[0.12] pl-2 font-mono text-[11px] leading-5 text-[#8a8a8a]">
            <span className="text-[#a3a3a3]">{m.reply_from ? nameOf(m.reply_from) : "unknown sender"}: </span>
            {m.reply_body}
          </p>
        )}
        {m.deleted ? (
          <p className="m-0 mt-1 text-[13px] italic text-[#8a8a8a]">message deleted</p>
        ) : (
          <>
            {m.file && <FileBlock file={m.file} />}
            {m.body && <div className="mt-1 text-[13px] leading-6 break-words text-[#e8e5e0]">{renderMarkdown(m, nameOf, copyText)}</div>}
          </>
        )}
        {!m.deleted && m.reactions && <ReactionsPills reactions={m.reactions} nameOf={nameOf} />}
        {chips.length > 0 && (
          <p className="m-0 mt-1.5 flex flex-wrap items-center gap-1.5">
            {chips.map((c) => <span key={c} className={CHIP}>{c}</span>)}
          </p>
        )}
      </div>
    </article>
  );
}

export default function AgenticLayout(props: LayoutProps): JSX.Element {
  const {
    snap, error, userid, displayName, dms, groups, servers, channels, itemFor, selected,
    select, title, nameOf, hist, typing, draft, setDraft, send, sending, layout, setLayout, exit,
  } = props;
  const [railOpen, setRailOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const railToggleRef = useRef<HTMLButtonElement>(null);
  const inspectorToggleRef = useRef<HTMLButtonElement>(null);

  const nodes = snap.node_status ?? [];
  const configured = snap.nodes ?? [];

  // Reachability has one source of truth per conversation kind: the contact row
  // for DMs, the group row (which server channels are) for everything else.
  const reachability = useMemo(() => {
    const states = new Map<string, string>();
    for (const c of snap.contacts ?? []) states.set(c.userid, c.pending ? "pending" : (c.relay_state ?? "unknown"));
    for (const g of snap.groups ?? []) states.set(`group:${g.group_id}`, g.relay_state ?? "unknown");
    return states;
  }, [snap.contacts, snap.groups]);

  const pics = useMemo(() => avatarPics(snap), [snap]);

  // `channels` repeats the per-server channels verbatim, so the sections dedupe
  // before printing one list.
  const channelItems = useMemo(() => {
    const seen = new Set<string>();
    return [...servers.flatMap((s) => s.channels), ...channels].filter((c) => {
      if (seen.has(c.conv)) return false;
      seen.add(c.conv);
      return true;
    });
  }, [servers, channels]);

  const sel = selected ? itemFor(selected) : undefined;
  const selTitle = selected ? title(selected) : "";
  const selServer = selected ? servers.find((s) => s.channels.some((c) => c.conv === selected)) : undefined;
  const isChannel = useMemo(() => channelItems.some((c) => c.conv === selected), [channelItems, selected]);
  const kind = !selected
    ? "no session"
    : selServer ? `channel in ${selServer.name}` : selected.startsWith("group:") ? "group" : "direct message";

  const contact = selected && !selected.startsWith("group:") ? (snap.contacts ?? []).find((c) => c.userid === selected) : undefined;
  const group = selected?.startsWith("group:") ? (snap.groups ?? []).find((g) => `group:${g.group_id}` === selected) : undefined;

  const participants = useMemo<NewUiMember[] | null>(() => {
    if (!selected) return null;
    if (selServer?.members?.length) return selServer.members.map((m) => ({ userid: m.userid, name: m.name, pic: m.pic }));
    if (group?.members?.length) return group.members.map((uid) => ({ userid: uid, name: nameOf(uid), pic: pics.get(uid) }));
    return null;
  }, [selected, selServer, group, nameOf, pics]);

  // Groups and server channels both read as "hash" targets; only DMs are
  // people. The header already names the conversation, so the composer's meta
  // says something the header does not: what is still waiting in the outbox.
  const hashTarget = isChannel || selected.startsWith("group:");
  const queued = snap.outbox_len ?? 0;

  // Conversation-scoped facts only: relay health has one surface, the
  // inspector's Relays block.
  const facts = [`${hist.length} line${hist.length === 1 ? "" : "s"}`];
  if (participants) facts.push(`${participants.length} participant${participants.length === 1 ? "" : "s"}`);

  const lastId = hist.length ? hist[hist.length - 1].id : "";
  useStickToBottom(scrollRef, `${selected}:${lastId}`, selected);

  // Sheets opened on a narrow window close when the session changes.
  useEffect(() => { setRailOpen(false); setInspectorOpen(false); }, [selected]);

  const railToggle = (
    <button type="button" ref={railToggleRef} onClick={() => setRailOpen(true)} aria-expanded={railOpen} aria-controls="agentic-rail" aria-label="Sessions" title="Sessions" className="icon-btn lg:hidden">
      <FiMessage size={18} />
    </button>
  );
  const inspectorToggle = (
    <button type="button" ref={inspectorToggleRef} onClick={() => setInspectorOpen(true)} aria-expanded={inspectorOpen} aria-controls="agentic-inspector" aria-label="Inspector" title="Inspector" className="icon-btn lg:hidden">
      <FiInfo size={18} />
    </button>
  );

  const emptyRail = dms.length === 0 && groups.length === 0 && channelItems.length === 0;

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#111111] text-white">
      <Sheet
        id="agentic-rail"
        label="Sessions"
        open={railOpen}
        onClose={() => setRailOpen(false)}
        toggleRef={railToggleRef}
        className="fixed inset-y-0 left-0 z-30 w-[232px] shrink-0 flex-col border-r border-white/[0.06] bg-[#1a1a1a] lg:static lg:z-auto lg:flex"
      >
        <header className="shrink-0 border-b border-white/[0.06] px-3 py-2">
          <div className="flex items-center gap-2">
            <img src="/logo.png" alt="" width={16} height={16} className="h-4 w-4 shrink-0" />
            <span className="font-mono text-[13px] font-semibold">roat</span>
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#8a8a8a]">{shortId(userid)}</span>
            <button type="button" onClick={() => setRailOpen(false)} aria-label="Close sessions" className="icon-btn lg:hidden">
              <FiX size={18} />
            </button>
          </div>
          {/* The switcher carries the one exit affordance; the rail supplies
              the chrome it sits in. */}
          <div className="mt-1.5">
            <LayoutSwitcher layout={layout} setLayout={setLayout} exit={exit} compact />
          </div>
        </header>

        <nav aria-label="Conversations" className="scroll-pane min-h-0 flex-1 overflow-y-auto px-2 py-1">
          {emptyRail ? (
            <div className="px-2 py-8 text-center">
              <p className="m-0 text-[12px] font-semibold text-[#d4d4d4]">No sessions</p>
              <p className="m-0 mt-1.5 text-[11px] text-[#8a8a8a]">Contacts, groups and server channels appear here as sessions.</p>
            </div>
          ) : (
            <>
              <SectionLabel>Direct</SectionLabel>
              {dms.length === 0 ? (
                <p className="m-0 px-2 py-1 text-[11px] text-[#8a8a8a]">No contacts yet.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {dms.map((it) => <SessionRow key={it.conv} item={it} channel={false} active={it.conv === selected} relay={reachability.get(it.conv) ?? "unknown"} onSelect={select} />)}
                </ul>
              )}
              {groups.length > 0 && (
                <>
                  <SectionLabel>Groups</SectionLabel>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {groups.map((it) => <SessionRow key={it.conv} item={it} channel={false} active={it.conv === selected} relay={reachability.get(it.conv) ?? "unknown"} onSelect={select} />)}
                  </ul>
                </>
              )}
              {channelItems.length > 0 && (
                <>
                  <SectionLabel>Channels</SectionLabel>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {channelItems.map((it) => <SessionRow key={it.conv} item={it} channel active={it.conv === selected} relay={reachability.get(it.conv) ?? "unknown"} onSelect={select} />)}
                  </ul>
                </>
              )}
            </>
          )}
        </nav>

        <footer className="flex shrink-0 items-center gap-2 border-t border-white/[0.06] px-3 py-2">
          <Avatar name={displayName} userid={userid} size={22} picB64={snap.profile_pic_b64} />
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{displayName || "You"}</span>
        </footer>
      </Sheet>

      <main aria-label={selected ? `Transcript: ${selTitle}` : "Transcript"} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {error && <p role="alert" className="m-0 shrink-0 bg-[#402020] px-4 py-1.5 text-[12px] font-semibold text-[#ffb4a8]">{error}</p>}
        {!selected ? (
          <div className="flex flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-1 px-2 py-2">{railToggle}{inspectorToggle}</div>
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
              <p className="m-0 font-mono text-[13px] font-semibold text-[#e8e5e0]">no session open</p>
              <p className="m-0 max-w-[40ch] text-[13px] leading-relaxed text-[#8a8a8a]">Pick a session in the rail to print its transcript here.</p>
            </div>
          </div>
        ) : (
          <>
            <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-white/[0.06] px-3 py-2">
              <span className="lg:hidden">{railToggle}</span>
              {hashTarget ? (
                <span aria-hidden className="shrink-0 text-[18px] font-medium leading-none text-[#8a8a8a]">#</span>
              ) : (
                sel && <Avatar name={selTitle} userid={sel.avatarId} size={22} picB64={sel.pic} />
              )}
              <div className="min-w-0 flex-1">
                <h1 className="m-0 truncate text-[13px] font-semibold">{selTitle}</h1>
                <p className="m-0 truncate font-mono text-[11px] text-[#8a8a8a]">{facts.join(" · ")}</p>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-[#8a8a8a]">{kind}</span>
              <span className="lg:hidden">{inspectorToggle}</span>
            </header>

            <div ref={scrollRef} role="log" aria-live="polite" className="scroll-pane flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-1">
              <div className={`flex min-h-full flex-col ${hist.length === 0 ? "items-center justify-center" : "justify-end"}`}>
                {hist.length === 0 ? (
                  <p className="m-0 font-mono text-[12px] text-[#8a8a8a]">no lines yet</p>
                ) : (
                  hist.map((m, i) => {
                    const prev = hist[i - 1];
                    const newDay = !prev || dayLabel(prev.ts) !== dayLabel(m.ts);
                    return (
                      <Fragment key={m.id}>
                        {newDay && (
                          <p role="separator" aria-label={dayLabel(m.ts)} className="m-0 mt-2 border-b border-white/[0.06] pb-1 font-mono text-[11px] text-[#8a8a8a]">
                            {dayLabel(m.ts)}
                          </p>
                        )}
                        <Line m={m} own={m.dir === "out"} me={userid} nameOf={nameOf} copyText={copyText} />
                      </Fragment>
                    );
                  })
                )}
              </div>
            </div>

            <TypingLine names={typing} inset="px-3" />
            <Composer
              value={draft}
              placeholder="Message"
              sending={sending}
              onChange={setDraft}
              onSend={send}
              prefix=">"
              meta={queued ? `${queued} queued` : undefined}
              variant="mono"
              hint="Enter to send, Shift+Enter for a newline"
            />
          </>
        )}
      </main>

      <Sheet
        id="agentic-inspector"
        label="Inspector"
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        toggleRef={inspectorToggleRef}
        className="fixed inset-y-0 right-0 z-30 w-[292px] shrink-0 flex-col border-l border-white/[0.06] bg-[#1a1a1a] lg:static lg:z-auto lg:flex lg:bg-transparent"
      >
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-white/[0.06] px-3">
          <h2 className="m-0 text-[11px] font-semibold text-[#8a8a8a]">Inspector</h2>
          <button type="button" onClick={() => setInspectorOpen(false)} aria-label="Close inspector" className="icon-btn ml-auto lg:hidden">
            <FiX size={18} />
          </button>
        </header>
        <div className="scroll-pane min-h-0 flex-1 overflow-y-auto">
          <Section heading="Conversation">
            <dl className="m-0">
              <LabelValue label="title" value={selTitle || "none"} divider />
              <LabelValue label="kind" value={kind} divider />
              <LabelValue label="conv" value={selected || "none"} mono divider />
              <LabelValue label="lines" value={String(hist.length)} mono divider />
            </dl>
          </Section>

          {contact && (
            <Section heading="Contact">
              <dl className="m-0">
                <LabelValue label="name" value={contact.name || shortId(contact.userid)} divider />
                <LabelValue label="relay" value={contact.relay_addr || "none"} mono divider />
                <LabelValue label="state" value={contact.pending ? "invite pending" : (contact.relay_state ?? "unknown")} divider />
                <LabelValue label="key" value={contact.recipient_key_id ? shortId(contact.recipient_key_id) : "none"} mono divider />
              </dl>
            </Section>
          )}

          {group && (
            <Section heading="Group">
              <dl className="m-0">
                <LabelValue label="name" value={group.name} divider />
                <LabelValue label="id" value={group.group_id} mono divider />
                <LabelValue label="revision" value={String(group.revision)} mono divider />
                <LabelValue label="state" value={group.relay_state ?? "unknown"} divider />
                <LabelValue label="owner" value={group.owner_userid === userid ? "you" : nameOf(group.owner_userid)} divider />
              </dl>
            </Section>
          )}

          {participants && (
            <Section heading={`Participants (${participants.length})`}>
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {participants.map((p) => (
                  <li key={p.userid} className="nui-row flex items-center gap-2 py-0.5">
                    <Avatar name={p.name} userid={p.userid} size={20} picB64={p.pic} />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-[#d4d4d4]">{p.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-[#8a8a8a]">{p.userid === userid ? "you" : shortId(p.userid)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section heading="Relays">
            {nodes.length > 0 ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {nodes.map((n) => (
                  <li key={n.addr} className="flex items-start gap-2 border-b border-white/[0.04] py-1.5 last:border-b-0">
                    <span aria-hidden className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${RELAY_DOT[n.state] ?? RELAY_DOT.unknown}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[11px] text-[#d4d4d4]">{n.addr}</span>
                      <span className="block truncate text-[11px] text-[#8a8a8a]">
                        {n.error ? `${n.state} · ${n.error}` : n.state} · checked {fmtListTime(n.at_ms)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : configured.length > 0 ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {configured.map((addr) => (
                  <li key={addr} className="flex items-start gap-2 border-b border-white/[0.04] py-1.5 last:border-b-0">
                    <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#8a8a8a]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[11px] text-[#d4d4d4]">{addr}</span>
                      <span className="block text-[11px] text-[#8a8a8a]">no status yet</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-[11px] text-[#8a8a8a]">No relay configured. Add one in Settings &gt; Network and this pane lists every address with its reachability.</p>
            )}
          </Section>

          <Section heading="Runtime">
            <dl className="m-0">
              <LabelValue label="account" value={displayName || shortId(userid)} divider />
              <LabelValue label="userid" value={shortId(userid)} mono divider />
              <LabelValue label="auth" value={snap.auth_mode ?? "unknown"} divider />
              <LabelValue label="device key" value={snap.recipient_key_id ? shortId(snap.recipient_key_id) : "none"} mono divider />
              <LabelValue label="outbox" value={`${queued} queued`} mono divider />
              <LabelValue label="hubs" value={String((snap.hubs ?? []).length)} mono divider />
              <LabelValue label="discovered" value={String((snap.discovered ?? []).length)} mono divider />
              <LabelValue label="pinned" value={String((snap.pinned ?? []).length)} mono divider />
              <LabelValue label="archived" value={String((snap.archived ?? []).length)} mono divider />
              <LabelValue label="ui lock" value={snap.lock_enabled ? `on · ${snap.lock_timeout_sec ?? 0}s` : "off"} divider />
            </dl>
          </Section>
        </div>
      </Sheet>
    </div>
  );
}
