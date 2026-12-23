// The New UI's shared surfaces: the menu of global entry points, the command
// sheet (search every conversation and message, jump to a hit, and the
// account-wide actions), the settings sheet, and the forms those lead to (add
// a person, create a group, join by invite, my contact card, forward). The
// layout owns only which surface is open; every field read here comes from the
// snapshot and every button calls LayoutProps, never the core.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { JSX } from "react";
import { Avatar, IdentityCard } from "../components";
import { FiCopy, FiLock, FiMoreHorizontal, FiPlus, FiRefreshCw, FiSearch, FiSettings, FiUpload, FiUserPlus, FiUsers, FiX } from "../icons";
import { scanQrImage } from "../qrScan";
import { shortId } from "../utils";
import { ActionRow, Dialog, SectionLabel } from "./parts";
import type { InvitePreview } from "../types";
import type { LayoutProps, NewUiItem, NewUiServer } from "./state";
import Settings from "./Settings";

const QRCodeLazy = lazy(() => import("react-qr-code"));

/** Which surface a layout has open. `null` is the closed state. */
export type SurfaceId = "search" | "settings" | "add" | "group" | "invite" | "card" | "forward";
export interface SurfaceState {
  id: SurfaceId | null;
  /** Forward keeps the message it is moving; every other surface has no
   *  payload, so a layout only sets this for that one. */
  forward?: { conv: string; msgId: string };
}

/** The global entry points the classic shell keeps in its sidebar, in one
 *  popover: add a person, create a group, join by invite, my card, refresh
 *  mailbox, settings and lock, plus the command sheet. */
export function AppMenu({ p, onOpen }: { p: LayoutProps; onOpen: (id: SurfaceId) => void }): JSX.Element {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const item = "flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[12px] text-[#d4d4d4] transition-colors hover:bg-white/[0.06] disabled:opacity-50";
  const pick = (id: SurfaceId) => { setOpen(false); onOpen(id); };
  return (
    <div className="relative shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="true" aria-label="More actions" title="More actions" className="icon-btn">
        <FiMoreHorizontal size={18} />
      </button>
      {open && (
        <>
          <div aria-hidden className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-40 flex w-52 flex-col gap-0.5 rounded-md bg-[#242424] p-1.5 shadow-2xl ring-1 ring-white/10">
            <button type="button" className={item} onClick={() => pick("search")}><FiSearch size={15} /> Search</button>
            <button type="button" className={item} onClick={() => pick("add")}><FiUserPlus size={15} /> Add a person</button>
            <button type="button" className={item} onClick={() => pick("group")}><FiUsers size={15} /> Create group</button>
            <button type="button" className={item} onClick={() => pick("invite")}><FiPlus size={15} /> Join by invite</button>
            <button type="button" className={item} onClick={() => pick("card")}><FiCopy size={15} /> My contact card</button>
            <div aria-hidden className="my-1 h-px bg-white/[0.06]" />
            <button type="button" className={item} disabled={p.busy} onClick={() => { setOpen(false); p.pollNow(); }}><FiRefreshCw size={15} /> Refresh mailbox</button>
            <button type="button" className={item} onClick={() => pick("settings")}><FiSettings size={15} /> Settings</button>
            <button type="button" className={item} disabled={p.busy} onClick={() => { setOpen(false); p.lock(p.snap.lock_enabled ? "ui" : "cmd"); }}><FiLock size={15} /> Lock roat</button>
          </div>
        </>
      )}
    </div>
  );
}

const HIT_ROW = "flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left transition-colors";

/** The classic shell's Ctrl+K, in every layout that can open the command
 *  sheet: one listener, so the shortcut cannot drift between layouts. */
export function useCommandShortcut(open: () => void): void {
  // The listener is registered once and reads the latest callback through a
  // ref: a layout passes an inline arrow, so a dependency on it would detach
  // and re-attach the listener on every render.
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); latest.current(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** The first channel of a server this account can actually open, so selecting a
 *  server lands somewhere real. */
export function firstOpenChannel(server: NewUiServer | undefined): NewUiItem | undefined {
  if (!server) return undefined;
  const live = server.channels.filter((c) => !c.archived);
  return live.find((c) => c.member) ?? live[0];
}

/** One row of a search result: avatar or hash, then the title, then the line
 *  that says why it matched. */
function HitRow({ pic, name, userid, title, sub, hash, active, onSelect, onHover }: {
  pic?: string; name: string; userid: string; title: string; sub: string; hash?: boolean;
  active: boolean; onSelect: () => void; onHover: () => void;
}): JSX.Element {
  return (
    <li className="m-0">
      <button type="button" onMouseEnter={onHover} onClick={onSelect} className={`${HIT_ROW} ${active ? "bg-white/10" : "hover:bg-white/[0.06]"}`}>
        {hash ? (
          <span aria-hidden className="w-6 shrink-0 text-center text-[15px] leading-none text-[#8a8a8a]">#</span>
        ) : (
          <Avatar name={name} userid={userid} size={26} picB64={pic} />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-semibold text-[#e8e5e0]">{title}</span>
          <span className="block truncate text-[11px] text-[#8a8a8a]">{sub}</span>
        </span>
      </button>
    </li>
  );
}

/** Search and jump: the classic shell's quick switcher, plus the account-wide
 *  actions that have no other home. Hits come from the snapshot's real history
 *  and from the conversation titles the rail already holds; with an empty box
 *  it lists the starred messages and the friend requests waiting on you. */
function CommandSheet({ p, onOpen, onClose }: { p: LayoutProps; onOpen: (id: SurfaceId) => void; onClose: () => void }): JSX.Element {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const query = q.trim().toLowerCase();

  const convs = useMemo(() => [...p.dms, ...p.groups, ...p.channels], [p.dms, p.groups, p.channels]);
  const chatHits = useMemo(() => (query ? convs.filter((c) => c.title.toLowerCase().includes(query)).slice(0, 8) : []), [convs, query]);
  const msgHits = useMemo(() => {
    if (!query) return [];
    const found: { conv: string; id: string; ts: number; body: string }[] = [];
    for (const [conv, msgs] of Object.entries(p.snap.history ?? {})) {
      for (const m of msgs) {
        const text = m.body || m.file?.name || "";
        if (text.toLowerCase().includes(query)) found.push({ conv, id: m.id, ts: m.ts, body: text });
      }
    }
    return found.sort((a, b) => b.ts - a.ts).slice(0, 8);
  }, [p.snap.history, query]);
  const starred = useMemo(
    () => Object.entries(p.snap.history ?? {}).flatMap(([conv, msgs]) => msgs.filter((m) => m.starred).map((m) => ({ conv, m }))).sort((a, b) => b.m.ts - a.m.ts).slice(0, 8),
    [p.snap.history],
  );
  const requests = p.snap.friend_requests ?? [];
  const unread = useMemo(() => convs.reduce((n, c) => n + c.unread, 0), [convs]);

  // The keyboard pool is built in render order, so Enter always runs the row
  // the highlight is on.
  const pool: (() => void)[] = query
    ? [
      ...chatHits.map((c) => () => { p.select(c.conv); onClose(); }),
      ...msgHits.map((m) => () => { p.flash(m.conv, m.id); onClose(); }),
    ]
    : starred.map((s) => () => { p.flash(s.conv, s.m.id); onClose(); });
  const active = pool.length ? Math.min(idx, pool.length - 1) : -1;
  const runAt = (i: number) => { const fn = pool[i]; if (fn) fn(); };

  return (
    <Dialog label="Search" open onClose={onClose} className="max-w-[560px] p-3">
      <div className="flex items-center gap-2 rounded-md bg-[#111111] px-3 py-2">
        <FiSearch size={16} className="shrink-0 text-[#8a8a8a]" />
        <input
          autoFocus
          value={q}
          onChange={(e) => { setQ(e.target.value); setIdx(0); }}
          aria-label="Jump to a conversation or search every message"
          placeholder="Jump to a conversation or search every message"
          className="min-w-0 flex-1 border-none bg-transparent text-[13px] text-white outline-none placeholder:text-[#8a8a8a]"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, Math.max(0, pool.length - 1))); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); runAt(active); }
            else if (e.key === "Escape") onClose();
          }}
        />
        <span className="shrink-0 font-mono text-[11px] text-[#8a8a8a]">{query ? `${pool.length} hit${pool.length === 1 ? "" : "s"}` : ""}</span>
      </div>

      <div className="mt-2 max-h-[52vh] overflow-y-auto">
        {query ? (
          <>
            {chatHits.length > 0 && (
              <>
                <SectionLabel>Conversations</SectionLabel>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {chatHits.map((c, i) => (
                    <HitRow
                      key={c.conv}
                      name={c.title}
                      userid={c.avatarId}
                      pic={c.pic}
                      hash={c.conv.startsWith("group:")}
                      title={c.title}
                      sub={c.unread > 0 ? `${c.unread} unread` : "open"}
                      active={i === active}
                      onHover={() => setIdx(i)}
                      onSelect={() => runAt(i)}
                    />
                  ))}
                </ul>
              </>
            )}
            {msgHits.length > 0 && (
              <>
                <SectionLabel>Messages</SectionLabel>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {msgHits.map((m, i) => {
                    const at = chatHits.length + i;
                    return <HitRow key={m.id} name={p.title(m.conv)} userid={m.conv.startsWith("group:") ? m.conv.slice(6) : m.conv} title={p.title(m.conv)} sub={m.body} active={at === active} onHover={() => setIdx(at)} onSelect={() => runAt(at)} />;
                  })}
                </ul>
              </>
            )}
            {pool.length === 0 && <p className="m-0 px-2 py-6 text-center text-[12px] text-[#8a8a8a]">Nothing matches “{q.trim()}”.</p>}
          </>
        ) : (
          <>
            {starred.length > 0 && (
              <>
                <SectionLabel>Starred messages</SectionLabel>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {starred.map((s, i) => (
                    <HitRow key={s.m.id} name={p.title(s.conv)} userid={s.conv.startsWith("group:") ? s.conv.slice(6) : s.conv} title={p.title(s.conv)} sub={s.m.deleted ? "deleted message" : s.m.body || s.m.file?.name || "attachment"} active={i === active} onHover={() => setIdx(i)} onSelect={() => runAt(i)} />
                  ))}
                </ul>
              </>
            )}
            {requests.length > 0 && (
              <>
                <SectionLabel>Friend requests</SectionLabel>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {requests.map((r) => (
                    <li key={r.userid} className="flex items-center gap-2 rounded px-2 py-1.5">
                      <Avatar name={r.name || shortId(r.userid)} userid={r.userid} size={26} picB64={r.pic_b64} />
                      <span className="min-w-0 flex-1 truncate text-[12px] text-[#d4d4d4]">{r.name || shortId(r.userid)}</span>
                      <button type="button" disabled={p.busy} onClick={() => p.friend(r.userid, "accept")} className="btn-primary !px-2.5 !py-0.5 !text-[11px]">Accept</button>
                      <button type="button" disabled={p.busy} onClick={() => p.friend(r.userid, "decline")} className="btn !px-2.5 !py-0.5 !text-[11px]">Decline</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <SectionLabel>Actions</SectionLabel>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              <ActionRow label="Add a person" hint="contact card" onClick={() => { onClose(); onOpen("add"); }} />
              <ActionRow label="Create group" onClick={() => { onClose(); onOpen("group"); }} />
              <ActionRow label="Join by invite" onClick={() => { onClose(); onOpen("invite"); }} />
              <ActionRow label="My contact card" onClick={() => { onClose(); onOpen("card"); }} />
              <ActionRow label="Settings" onClick={() => { onClose(); onOpen("settings"); }} />
              <ActionRow label="Refresh mailbox" disabled={p.busy} onClick={() => { onClose(); p.pollNow(); }} />
              {unread > 0 && <ActionRow label="Mark all chats as read" hint={String(unread)} disabled={p.busy} onClick={() => { onClose(); p.markAllRead(); }} />}
              <ActionRow label="Lock roat" disabled={p.busy} onClick={() => { onClose(); p.lock(p.snap.lock_enabled ? "ui" : "cmd"); }} />
            </ul>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Add a person from a contact card, or from a QR image of one. Nothing is
 *  cleaned up here: the core validates the card, and a rejected one keeps the
 *  text in the box. */
function AddPersonDialog({ p, onClose }: { p: LayoutProps; onClose: () => void }): JSX.Element {
  const [card, setCard] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog label="Add a person" open onClose={onClose}>
      <header className="flex items-center justify-between">
        <h3 className="m-0 text-[15px] font-semibold text-[#e8e5e0]">Add a person</h3>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className="icon-btn"><FiX size={17} /></button>
      </header>
      <p className="m-0 mt-2 text-[12px] leading-relaxed text-[#8a8a8a]">Paste the contact card someone shared with you. Their signing key gets pinned, so only their keys can message you.</p>
      <textarea
        autoFocus
        rows={5}
        value={card}
        onChange={(e) => setCard(e.target.value)}
        aria-label="Contact card"
        placeholder="Paste contact card"
        className="field mt-2 w-full font-mono !text-[11px]"
      />
      <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Name for this contact" placeholder="Name for this contact (optional)" className="field mt-2 w-full" />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        aria-label="Scan a QR image"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setNote("");
          const text = await scanQrImage(f);
          if (text) setCard(text);
          else setNote("No QR code found in that image.");
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}><FiUpload size={15} /> Scan QR image</button>
        <span className="flex-1" />
        <button
          type="button"
          className="btn-primary"
          disabled={!card.trim() || busy}
          onClick={() => { setBusy(true); void p.addContact(card, name).then((ok) => { setBusy(false); if (ok) onClose(); }); }}
        >
          Add person
        </button>
      </div>
      {note && <p className="m-0 mt-2 text-[11px] text-[#ffb4a8]">{note}</p>}
    </Dialog>
  );
}

/** Create a group with the contacts that already have keys here. */
function GroupDialog({ p, onClose }: { p: LayoutProps; onClose: () => void }): JSX.Element {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const contacts = p.snap.contacts ?? [];
  return (
    <Dialog label="Create group" open onClose={onClose}>
      <header className="flex items-center justify-between">
        <h3 className="m-0 text-[15px] font-semibold text-[#e8e5e0]">Create group</h3>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className="icon-btn"><FiX size={17} /></button>
      </header>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label="Group name" placeholder="Group name" className="field mt-3 w-full" />
      <SectionLabel>Members</SectionLabel>
      {contacts.length === 0 ? (
        <p className="m-0 px-2 pb-1 text-[11px] text-[#8a8a8a]">Add a person first: a group is built from contacts you already hold keys for.</p>
      ) : (
        <ul className="m-0 flex max-h-56 list-none flex-col gap-0.5 overflow-y-auto p-0">
          {contacts.map((c) => (
            <li key={c.userid} className="m-0">
              <label className="nui-row flex cursor-pointer select-none items-center gap-2.5 rounded px-2 py-1.5 hover:bg-white/[0.04]">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-neutral-300"
                  checked={picked.includes(c.userid)}
                  onChange={(e) => setPicked((v) => (e.target.checked ? [...v, c.userid] : v.filter((x) => x !== c.userid)))}
                />
                <Avatar name={c.name} userid={c.userid} size={26} picB64={c.pic_b64} />
                <span className="min-w-0 flex-1 truncate text-[12px] text-[#d4d4d4]">{c.name || shortId(c.userid)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={!name.trim() || busy}
          onClick={() => { setBusy(true); void p.createGroup(name.trim(), picked).then((ok) => { setBusy(false); if (ok) onClose(); }); }}
        >
          Create group
        </button>
      </div>
    </Dialog>
  );
}

/** Join a group or a server from an invite code: preview first, then redeem,
 *  the same two steps as the classic shell, including the relays it adds. */
function InviteDialog({ p, onClose }: { p: LayoutProps; onClose: () => void }): JSX.Element {
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [note, setNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <Dialog label="Join by invite" open onClose={onClose}>
      <header className="flex items-center justify-between">
        <h3 className="m-0 text-[15px] font-semibold text-[#e8e5e0]">Join by invite</h3>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className="icon-btn"><FiX size={17} /></button>
      </header>
      <p className="m-0 mt-2 text-[12px] leading-relaxed text-[#8a8a8a]">Paste an invite code, or scan its QR image. You see what it is before you join.</p>
      <textarea
        autoFocus
        rows={4}
        value={code}
        onChange={(e) => { setCode(e.target.value); setPreview(null); }}
        aria-label="Invite code"
        placeholder="Invite code"
        className="field mt-2 w-full font-mono !text-[11px]"
      />
      {preview && (
        <div className="mt-2 rounded-md bg-[#111111] p-3">
          <p className="m-0 text-[12px] font-semibold text-[#e8e5e0]">{preview.name}</p>
          <p className="m-0 mt-0.5 text-[11px] text-[#8a8a8a]">
            {preview.kind === "server" ? "Server" : "Group"} · {preview.member_count} member{preview.member_count === 1 ? "" : "s"} · owner {preview.owner_name || shortId(preview.owner_userid)}
          </p>
          {preview.nodes.length > 0 && <p className="m-0 mt-1 break-all text-[11px] text-[#a3a3a3]">Relays added: {preview.nodes.join(", ")}</p>}
          {preview.accepted && <p className="m-0 mt-1 text-[11px] text-[#a3a3a3]">You already joined this {preview.kind === "server" ? "server" : "group"}.</p>}
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        aria-label="Scan an invite QR image"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setNote("");
          const text = await scanQrImage(f);
          if (text) { setCode(text); setPreview(null); }
          else setNote("No QR code found in that image.");
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}><FiUpload size={15} /> Scan QR image</button>
        <span className="flex-1" />
        {preview ? (
          <button type="button" className="btn-primary" disabled={p.busy} onClick={() => void p.redeemInvite(code.trim()).then((ok) => { if (ok) onClose(); })}>
            Join{preview.nodes.length ? " and add relays" : ""}
          </button>
        ) : (
          <button type="button" className="btn-primary" disabled={!code.trim() || p.busy} onClick={() => void p.previewInvite(code.trim()).then((r) => { if (r) setPreview(r); })}>
            Preview invite
          </button>
        )}
      </div>
      {note && <p className="m-0 mt-2 text-[11px] text-[#ffb4a8]">{note}</p>}
    </Dialog>
  );
}

/** The account's own contact card: the classic card, its QR, the card text and
 *  the two copies. */
function CardDialog({ p, onClose }: { p: LayoutProps; onClose: () => void }): JSX.Element {
  const [text, setText] = useState("");
  const { cardText } = p;
  useEffect(() => { void cardText().then(setText); }, [cardText]);
  const userid = p.snap.userid ?? "";
  return (
    <Dialog label="My contact card" open onClose={onClose} className="max-w-[520px] p-5">
      <header className="flex items-center justify-between">
        <h3 className="m-0 text-[15px] font-semibold text-[#e8e5e0]">My contact card</h3>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className="icon-btn"><FiX size={17} /></button>
      </header>
      <div className="mt-3 flex flex-col items-center gap-3">
        <IdentityCard name={p.displayName} userid={userid} senderKeyId={p.snap.sender_key_id} picB64={p.snap.profile_pic_b64} />
        <div className="flex items-center gap-4">
          <div className="shrink-0 rounded-lg bg-white p-2">
            {userid
              ? <Suspense fallback={<div className="skeleton h-[132px] w-[132px] rounded-lg" />}><QRCodeLazy value={userid} size={132} bgColor="#ffffff" fgColor="#111111" /></Suspense>
              : null}
          </div>
          <p className="m-0 max-w-[240px] text-[11px] leading-relaxed text-[#8a8a8a]">Scan to compare user IDs out of band. The card text carries your keys.</p>
        </div>
        <details className="w-full text-[11px] text-[#8a8a8a]">
          <summary className="cursor-pointer select-none">Card text</summary>
          <textarea readOnly value={text} aria-label="Your contact card" rows={4} className="field mt-2 w-full font-mono !text-[11px]" />
        </details>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary flex-1 justify-center" onClick={() => p.copyCard()}><FiCopy size={15} /> Copy card</button>
        <button type="button" className="btn flex-1 justify-center" onClick={() => p.copyId(userid)}>Copy user ID</button>
      </div>
    </Dialog>
  );
}

/** Where a forwarded message goes: every contact and every group this account
 *  is actually in, the same destination list the classic shell offers. */
function ForwardDialog({ p, source, onClose }: { p: LayoutProps; source: { conv: string; msgId: string }; onClose: () => void }): JSX.Element {
  const groups = (p.snap.groups ?? []).filter((g) => g.accepted);
  return (
    <Dialog label="Forward message" open onClose={onClose}>
      <header className="flex items-center justify-between">
        <h3 className="m-0 text-[15px] font-semibold text-[#e8e5e0]">Forward message</h3>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className="icon-btn"><FiX size={17} /></button>
      </header>
      <p className="m-0 mt-2 text-[12px] text-[#8a8a8a]">Choose where this message goes.</p>
      <ul className="m-0 mt-2 flex max-h-72 list-none flex-col gap-0.5 overflow-y-auto p-0">
        {p.dms.map((c) => (
          <li key={c.conv} className="m-0">
            <button type="button" disabled={p.busy} onClick={() => { p.forwardMsg(source.conv, source.msgId, c.conv); onClose(); }} className={`${HIT_ROW} hover:bg-white/[0.06] disabled:opacity-50`}>
              <Avatar name={c.title} userid={c.avatarId} size={30} picB64={c.pic} />
              <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[#e8e5e0]">{c.title}</span>
            </button>
          </li>
        ))}
        {groups.map((g) => (
          <li key={g.group_id} className="m-0">
            <button type="button" disabled={p.busy} onClick={() => { p.forwardMsg(source.conv, source.msgId, `group:${g.group_id}`); onClose(); }} className={`${HIT_ROW} hover:bg-white/[0.06] disabled:opacity-50`}>
              <span aria-hidden className="w-6 shrink-0 text-center text-[15px] leading-none text-[#8a8a8a]">#</span>
              <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[#e8e5e0]">{g.name}</span>
            </button>
          </li>
        ))}
        {p.dms.length === 0 && groups.length === 0 && <li className="m-0 px-2 py-4 text-center text-[12px] text-[#8a8a8a]">Nothing to forward to yet.</li>}
      </ul>
    </Dialog>
  );
}

/** Every shared surface, rendered for whichever id the layout has open. A
 *  layout owns only the id, so no dialog logic is written three times. */
export function Surfaces({ p, state, onOpen, onClose }: {
  p: LayoutProps;
  state: SurfaceState;
  onOpen: (id: SurfaceId) => void;
  onClose: () => void;
}): JSX.Element | null {
  switch (state.id) {
    case "search": return <CommandSheet p={p} onOpen={onOpen} onClose={onClose} />;
    case "settings": return <Settings p={p} onClose={onClose} />;
    case "add": return <AddPersonDialog p={p} onClose={onClose} />;
    case "group": return <GroupDialog p={p} onClose={onClose} />;
    case "invite": return <InviteDialog p={p} onClose={onClose} />;
    case "card": return <CardDialog p={p} onClose={onClose} />;
    case "forward": return state.forward ? <ForwardDialog p={p} source={state.forward} onClose={onClose} /> : null;
    default: return null;
  }
}

/** The relay block a details pane shows: every configured address with the
 *  reachability the snapshot last measured, so all three panes read the same. */
export function RelayList({ nodes, configured }: { nodes: { addr: string; state: string; error?: string | null }[]; configured: string[] }): JSX.Element {
  if (nodes.length > 0) {
    return (
      <ul className="m-0 flex list-none flex-col p-0">
        {nodes.map((n) => (
          <li key={n.addr} className="flex items-start gap-2 border-b border-white/[0.04] py-1.5 last:border-b-0">
            <span aria-hidden className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${n.state === "ok" ? "bg-[#3dd68c]" : n.state === "err" ? "bg-[#ff8a7a]" : "bg-[#8a8a8a]"}`} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-[11px] text-[#d4d4d4]">{n.addr}</span>
              <span className="block truncate text-[11px] text-[#8a8a8a]">{n.error ? `${n.state} · ${n.error}` : n.state}</span>
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (configured.length > 0) {
    return (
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
    );
  }
  return <p className="m-0 text-[11px] leading-relaxed text-[#8a8a8a]">No relay configured. Add one in Settings &gt; Network and every address is listed here with its reachability.</p>;
}
