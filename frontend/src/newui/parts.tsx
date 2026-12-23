// Shared New UI leaf primitives. Data in, markup out: no command calls, no
// snapshot reads, no layout chrome, so Bar, Slam and Agentic draw the same
// transcript with the same weights. Anything a layout needs beyond these
// belongs in LayoutProps; anything repeated in two layouts belongs here.
import { useEffect, useRef, useState, type JSX, type ReactNode, type RefObject } from "react";
import { AttachmentView, Avatar, dataUrl } from "../components";
import { REACTIONS, REACTION_NAMES } from "../emoji";
import { FiCornerUpLeft, FiCopy, FiDownload, FiEdit2, FiFileText, FiPaperclip, FiSend, FiShare2, FiSmile, FiTrash2, FiX } from "../icons";
import { fmtBytes, shortId } from "../utils";
import type { Contact, FileData, FriendRequest, GroupMemberDetail, Msg, Snapshot } from "../types";

/** Sentence-case group heading: 11px, muted, one level only. Uppercase
 *  tracked labels are reserved for nothing in this UI. */
export function SectionLabel({ children }: { children: ReactNode }): JSX.Element {
  return <p className="m-0 px-2 pb-1 pt-2 text-[11px] font-semibold text-[#8a8a8a]">{children}</p>;
}

/** One label/value row of a details list. `divider` adds the hairline rule the
 *  inspector wants and the small account panel does not. */
export function LabelValue({ label, value, mono = false, divider = false }: { label: string; value: string; mono?: boolean; divider?: boolean }): JSX.Element {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${divider ? "border-b border-white/[0.04] py-1 last:border-b-0" : ""}`}>
      <dt className="m-0 shrink-0 text-[11px] text-[#8a8a8a]">{label}</dt>
      <dd className={`m-0 truncate text-[12px] text-[#d4d4d4] ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

/** One row of a menu-style action list: the one look for every action that is
 *  not the single primary button of a form. */
export function ActionRow({ label, hint, onClick, disabled = false, danger = false }: {
  label: string; hint?: string; onClick: () => void; disabled?: boolean; danger?: boolean;
}): JSX.Element {
  return (
    <li className="m-0">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={`nui-row flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] transition-colors disabled:opacity-50 ${danger ? "text-[#ff8a7a] hover:bg-white/[0.06]" : "text-[#d4d4d4] hover:bg-white/[0.06]"}`}
      >
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {hint && <span className="shrink-0 font-mono text-[11px] text-[#8a8a8a]">{hint}</span>}
      </button>
    </li>
  );
}

/** The actions the classic shell puts on one conversation, in the one order and
 *  the one look: what the open chat is for (pin, archive, mute, read), where it
 *  can be shared, and the two ways out of it. Everything it needs is real
 *  snapshot state, passed in by the layout that owns the pane. */
export function ConversationActions(props: {
  pinned: boolean;
  archived: boolean;
  muted: boolean;
  busy: boolean;
  /** Absent when this conversation has no invite of its own. */
  invite?: { label: string; run: () => void };
  /** Absent for a direct message: there is nothing to leave. */
  leave?: { label: string; run: () => void };
  onPin: () => void;
  onArchive: () => void;
  onMute: () => void;
  onRead: () => void;
  onDelete: () => void;
  /** Absent when the transcript is empty: there is nothing to copy. */
  onCopyTranscript?: () => void;
}): JSX.Element {
  const { pinned, archived, muted, busy, invite, leave, onPin, onArchive, onMute, onRead, onDelete, onCopyTranscript } = props;
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      <ActionRow label={pinned ? "Unpin chat" : "Pin chat"} disabled={busy} onClick={onPin} />
      <ActionRow label={archived ? "Unarchive chat" : "Archive chat"} disabled={busy} onClick={onArchive} />
      <ActionRow label={muted ? "Unmute chat" : "Mute chat"} hint={muted ? "muted" : undefined} disabled={busy} onClick={onMute} />
      <ActionRow label="Mark as read" disabled={busy} onClick={onRead} />
      {onCopyTranscript && <ActionRow label="Copy transcript" disabled={busy} onClick={onCopyTranscript} />}
      {invite && <ActionRow label={invite.label} disabled={busy} onClick={invite.run} />}
      {leave && <ActionRow label={leave.label} danger disabled={busy} onClick={leave.run} />}
      <ActionRow label="Delete chat" danger disabled={busy} onClick={onDelete} />
    </ul>
  );
}

/** Who a profile card is about: a contact record when there is one, the friend
 *  request that arrived before it, a shared group's member detail as the last
 *  place the keys show up, or the account holder's own snapshot fields. */
export interface ProfilePerson {
  userid: string;
  name: string;
  picB64?: string;
  contact?: Contact;
  request?: FriendRequest;
  detail?: GroupMemberDetail;
  self?: { recipientKeyId?: string; senderKeyId?: string; deviceKeyId?: string; authMode?: string; relays: number };
}

/** The person's card: avatar, name, full id, and the rows the classic contact
 *  view prints, built only from fields this snapshot really carries. */
export function ProfileCard({ person, badge, actions }: { person: ProfilePerson; badge?: ReactNode; actions?: ReactNode }): JSX.Element {
  const rows: [string, string][] = [["User ID", shortId(person.userid)]];
  if (person.self) {
    if (person.self.recipientKeyId) rows.push(["Recipient key", shortId(person.self.recipientKeyId)]);
    if (person.self.senderKeyId) rows.push(["Signer key", shortId(person.self.senderKeyId)]);
    if (person.self.deviceKeyId) rows.push(["Device key", shortId(person.self.deviceKeyId)]);
    if (person.self.authMode) rows.push(["Auth", person.self.authMode]);
    rows.push(["Relays", `${person.self.relays} configured`]);
  } else {
    const relay = person.contact?.relay_addr ?? "";
    rows.push(["Relay", relay || "none"]);
    rows.push(["Relay state", person.contact?.pending ? "invite pending" : person.contact?.relay_state ?? "unknown"]);
    const recipient = person.contact?.recipient_key_id ?? person.request?.recipient_key_id ?? person.detail?.recipient_key_id;
    const signer = person.contact?.sender_key_id ?? person.request?.sender_key_id ?? person.detail?.sender_key_id;
    if (recipient) rows.push(["Recipient key", shortId(recipient)]);
    if (signer) rows.push(["Signer key", shortId(signer)]);
  }
  return (
    <div className="flex flex-col items-center gap-1 px-3 py-3">
      <Avatar name={person.name} userid={person.userid} size={64} picB64={person.picB64} />
      <p className="m-0 mt-0.5 text-center text-[14px] font-semibold text-[#e8e5e0]">{person.name}</p>
      <p title={person.userid} className="m-0 max-w-full truncate text-center font-mono text-[11px] text-[#8a8a8a]">{shortId(person.userid)}</p>
      {badge}
      <dl className="m-0 mt-1.5 w-full">
        {rows.map(([label, value]) => <LabelValue key={label} label={label} value={value} mono divider />)}
      </dl>
      {actions && <div className="mt-2 flex w-full flex-wrap gap-1.5">{actions}</div>}
    </div>
  );
}

/** The actions the classic shell puts behind a message, in one strip: the same
 *  emoji set, then reply, forward, copy, star, edit and delete (own messages
 *  only) and download (attachments only). The layout positions and reveals it;
 *  the two-step delete is owned here. */
export function RowActions({ m, own, busy, onReact, onReply, onForward, onCopy, onStar, onEdit, onDelete, onDownload, className = "" }: {
  m: Msg;
  own: boolean;
  busy: boolean;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onForward: () => void;
  onCopy: () => void;
  onStar: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDownload?: () => void;
  className?: string;
}): JSX.Element {
  const [picking, setPicking] = useState(false);
  const [armed, setArmed] = useState(false);
  const btn = "icon-btn !h-7 !w-7";
  return (
    <span className={`flex flex-col items-end gap-1 ${className}`}>
      {picking && (
        <span className="flex flex-wrap justify-end gap-0.5 rounded-md bg-[#262626] px-1.5 py-1 shadow-xl ring-1 ring-white/10">
          {REACTIONS.map((em) => (
            <button key={em} type="button" disabled={busy} aria-label={`React with ${REACTION_NAMES[em] ?? em}`} title={`React with ${REACTION_NAMES[em] ?? em}`} onClick={() => { setPicking(false); onReact(em); }} className="rounded px-0.5 text-[17px] leading-none transition-colors hover:bg-white/10 disabled:opacity-50">{em}</button>
          ))}
        </span>
      )}
      <span className="flex items-center gap-0.5 rounded-md bg-[#262626] px-1 py-0.5 shadow-xl ring-1 ring-white/10">
        {!m.deleted && <button type="button" className={btn} disabled={busy} aria-expanded={picking} aria-label="React" title="React" onClick={() => setPicking((v) => !v)}><FiSmile size={15} /></button>}
        <button type="button" className={btn} disabled={busy} aria-label="Reply" title="Reply" onClick={onReply}><FiCornerUpLeft size={15} /></button>
        <button type="button" className={btn} disabled={busy} aria-label="Forward" title="Forward" onClick={onForward}><FiShare2 size={15} /></button>
        <button type="button" className={btn} disabled={busy} aria-label="Copy text" title="Copy text" onClick={onCopy}><FiCopy size={15} /></button>
        <button type="button" className={btn} disabled={busy} aria-label={m.starred ? "Unstar message" : "Star message"} title={m.starred ? "Unstar message" : "Star message"} onClick={onStar}>{m.starred ? "★" : "☆"}</button>
        {m.file && onDownload && <button type="button" className={btn} disabled={busy} aria-label="Download attachment" title="Download attachment" onClick={onDownload}><FiDownload size={15} /></button>}
        {own && !m.deleted && <button type="button" className={btn} disabled={busy} aria-label="Edit message" title="Edit message" onClick={onEdit}><FiEdit2 size={15} /></button>}
        {own && (armed ? (
          <button type="button" disabled={busy} onClick={() => { setArmed(false); onDelete(); }} className="rounded bg-[#5c2323] px-2 py-1 text-[11px] font-semibold text-[#ffb4a8]">Delete?</button>
        ) : (
          <button type="button" className={`${btn} hover:!text-red-300`} disabled={busy} aria-label="Delete message" title="Delete message" onClick={() => { setArmed(true); window.setTimeout(() => setArmed(false), 4000); }}><FiTrash2 size={15} /></button>
        ))}
      </span>
    </span>
  );
}

/** The one feedback line every layout prints, with the classic shell's toast
 *  geometry. The data layer owns the text and its timer; this is only markup. */
export function Toast({ notice }: { notice: string }): JSX.Element | null {
  if (!notice) return null;
  return <div className="toast" role="status" aria-live="polite">{notice}</div>;
}

/** What the composer is answering or rewriting, above the box: one banner for
 *  both, because they are the same "this send is not a new message". */
export function ReplyBanner({ label, body, onCancel }: { label: string; body: string; onCancel: () => void }): JSX.Element {
  return (
    <div className="flex items-center gap-2 border-b border-white/[0.06] bg-[#1a1a1a] px-3 py-1.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-semibold text-[#d4d4d4]">{label}</span>
        <span className="block truncate text-[12px] text-[#8a8a8a]">{body || "attachment"}</span>
      </span>
      <button type="button" onClick={onCancel} aria-label="Cancel" title="Cancel" className="icon-btn shrink-0"><FiX size={15} /></button>
    </div>
  );
}

/** Staged attachments, one row each, with the one way to drop one. */
export function AttachTray({ files, onRemove }: { files: { name: string; size: number }[]; onRemove: (index: number) => void }): JSX.Element | null {
  if (files.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 border-b border-white/[0.06] bg-[#1a1a1a] px-3 py-1.5 p-0">
      {files.map((f, i) => (
        <li key={`${f.name}:${i}`} className="flex items-center gap-2 text-[12px]">
          <FiFileText size={14} className="shrink-0 text-[#a3a3a3]" />
          <span className="min-w-0 flex-1 truncate text-[#d4d4d4]">{f.name}</span>
          <span className="shrink-0 text-[11px] tnum text-[#8a8a8a]">{fmtBytes(f.size)}</span>
          <button type="button" onClick={() => onRemove(i)} aria-label={`Remove ${f.name}`} title="Remove attachment" className="icon-btn shrink-0"><FiX size={14} /></button>
        </li>
      ))}
    </ul>
  );
}

/** One centred modal for the forms that are not a side pane. Same dialog
 *  contract as Sheet: Escape closes, focus moves in, the scrim is mouse-only. */
export function Dialog({ label, open, onClose, toggleRef, className = "", children }: {
  label: string;
  open: boolean;
  onClose: () => void;
  toggleRef?: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}): JSX.Element | null {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // The panel takes focus, not its first control: a dialog that lands on a
    // close or avatar button reads as a boxed outline around an unrelated
    // control before the reader has seen the surface.
    panelRef.current?.focus();
    return () => toggleRef?.current?.focus();
  }, [open, toggleRef]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-xl bg-[#1a1a1a] shadow-2xl ring-1 ring-white/[0.06] outline-none ${className || "max-w-[440px] p-5"}`}
      >
        {children}
      </div>
    </div>
  );
}

/** One relay status colour for every layout's footer: green all reachable,
 *  amber partial, red none, grey when nothing is configured. */
export function relayTone(ok: number, total: number): string {
  if (total === 0) return "bg-[#8a8a8a]";
  if (ok === total) return "bg-[#3dd68c]";
  return ok > 0 ? "bg-[#e5b567]" : "bg-[#ff8a7a]";
}

/** Copy-to-clipboard for rendered markdown; false when the browser refuses,
 *  which is what the markdown copy affordance reports. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Every profile picture the snapshot carries (contacts and members of groups
 *  and servers), so a layout never guesses an avatar. */
export function avatarPics(snap: Snapshot): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of snap.contacts ?? []) if (c.pic_b64) map.set(c.userid, c.pic_b64);
  for (const g of snap.groups ?? []) for (const d of g.members_detail ?? []) if (d.pic_b64) map.set(d.userid, d.pic_b64);
  for (const s of snap.servers ?? []) for (const d of s.members_detail ?? []) if (d.pic_b64) map.set(d.userid, d.pic_b64);
  return map;
}

/** One modal surface for the panes that only exist below `lg`. Every layout's
 *  member, details, session and inspector sheet goes through it, so the dialog
 *  role, the Escape key, the focus move in and the focus return to the toggle
 *  are written once. The scrim is mouse-only: no tab stop, out of the a11y
 *  tree, so it can never announce as its own control. */
export function Sheet({ id, label, open, onClose, toggleRef, className, children }: {
  id: string;
  label: string;
  open: boolean;
  onClose: () => void;
  toggleRef: RefObject<HTMLElement | null>;
  className: string;
  children: ReactNode;
}): JSX.Element {
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    // Focus the panel itself, not its first control: a drawer that lands on
    // the close button reads as a dialog with a boxed X and nothing else.
    panelRef.current?.focus();
    return () => toggleRef.current?.focus();
  }, [open, toggleRef]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <>
      {open && <button type="button" tabIndex={-1} aria-hidden onClick={onClose} className="fixed inset-0 z-20 bg-black/50 lg:hidden" />}
      <aside
        id={id}
        ref={panelRef}
        aria-label={label}
        role={open ? "dialog" : undefined}
        aria-modal={open ? "true" : undefined}
        tabIndex={-1}
        className={`${open ? "flex" : "hidden"} outline-none ${className}`}
      >
        {children}
      </aside>
    </>
  );
}

/** Unread count in one geometry for every list. The count is also part of the
 *  row's accessible name, so the badge itself stays out of the a11y tree. */
export function UnreadBadge({ count }: { count: number }): JSX.Element | null {
  if (count <= 0) return null;
  return (
    <span aria-hidden className="badge-accent inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold tnum">
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** The one image viewer: opened from the attachment once its bytes have
 *  loaded, so every layout gets click-to-zoom without wiring it. `b64` is the
 *  bytes `AttachmentView` already fetched; the viewer never fetches again. */
function Lightbox({ file, b64, onClose, onDownload }: { file: FileData; b64: string; onClose: () => void; onDownload?: () => void }): JSX.Element {
  return (
    <div role="dialog" aria-modal="true" aria-label="Image viewer" className="fixed inset-0 z-[90] flex flex-col items-center justify-center bg-black/90 p-6" onClick={onClose}>
      <img src={dataUrl(file.mime, b64)} alt={file.name} className="max-h-[80vh] max-w-[92vw] rounded-md object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
      <div className="mt-4 flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
        <span className="font-mono text-[13px] text-[#d4d4d4]">{file.name} · {fmtBytes(file.size)}</span>
        {onDownload && <button type="button" className="btn" onClick={onDownload}><FiDownload size={15} /> Download</button>}
        <button type="button" autoFocus className="icon-btn" onClick={onClose} aria-label="Close image viewer" title="Close image viewer"><FiX size={18} /></button>
      </div>
    </div>
  );
}

/** One attachment, rendered through the shared `AttachmentView`: its bytes
 *  arrive on demand (the snapshot carries metadata only) and it reports
 *  loading or failure in place. An image opens this UI's viewer; `onDownload`
 *  is the layout's own action, and without it the block stays a report. */
export function FileBlock({ file, onDownload }: { file: FileData; onDownload?: () => void }): JSX.Element {
  const [viewerB64, setViewerB64] = useState<string | null>(null);
  const block = (
    <AttachmentView
      file={file}
      onDownload={onDownload}
      onImageOpen={file.mime.startsWith("image/") ? (b64) => setViewerB64(b64) : undefined}
    />
  );
  const media = file.mime.startsWith("image/") || file.mime.startsWith("video/") || file.mime.startsWith("audio/");
  return (
    <>
      {media ? <div className="mt-1 max-w-[420px]">{block}</div> : block}
      {viewerB64 !== null && <Lightbox file={file} b64={viewerB64} onClose={() => setViewerB64(null)} onDownload={onDownload} />}
    </>
  );
}

/** Reactions as read-only pills: the snapshot carries who reacted with what,
 *  but no command in LayoutProps toggles them, so they report rather than
 *  invite a click. */
export function ReactionsPills({ reactions, nameOf }: { reactions: Record<string, string>; nameOf: (uid?: string) => string }): JSX.Element | null {
  const counts = new Map<string, string[]>();
  for (const [uid, emoji] of Object.entries(reactions)) {
    const users = counts.get(emoji);
    if (users) users.push(uid);
    else counts.set(emoji, [uid]);
  }
  if (counts.size === 0) return null;
  const pills = [...counts].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-1 p-0 pt-1">
      {pills.map(([emoji, users]) => {
        const who = users.map((u) => nameOf(u)).join(", ");
        return (
          <li key={emoji} role="img" title={who} aria-label={`${emoji} from ${who}`} className="inline-flex items-center gap-1 rounded border border-white/[0.08] px-1.5 py-0.5">
            <span aria-hidden className="text-[13px] leading-none">{emoji}</span>
            <span aria-hidden className="text-[11px] font-semibold tnum text-[#a3a3a3]">{users.length}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Who is typing in the open conversation, from the real `snap.typing`
 *  field. Announced politely; the dots are the same ones the classic shell
 *  uses for typing, and nowhere else. `inset` is the transcript's own
 *  horizontal padding, so this line sits on the message column it belongs to
 *  instead of inventing a third indent. */
export function TypingLine({ names, inset = "px-2" }: { names: string[]; inset?: string }): JSX.Element | null {
  if (names.length === 0) return null;
  const label = names.length === 1
    ? `${names[0]} is typing`
    : names.length === 2
      ? `${names[0]} and ${names[1]} are typing`
      : "Several people are typing";
  return (
    <p role="status" className={`m-0 flex items-center gap-2 ${inset} pb-1 text-[11px] text-[#8a8a8a]`}>
      <span aria-hidden className="flex items-center gap-0.5">
        <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#a3a3a3]" />
        <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#a3a3a3]" style={{ animationDelay: "0.16s" }} />
        <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#a3a3a3]" style={{ animationDelay: "0.32s" }} />
      </span>
      {label}
    </p>
  );
}

/** The one composer: grows to 160px, Enter sends (IME composition respected),
 *  Shift+Enter breaks the line, and the send affordance is disabled while
 *  sending or empty. Focus is signalled on the container so it cannot be
 *  clipped: the border the other layouts already use, plus the same
 *  accent-coloured shadow a `.field` gets, which keeps the primary input
 *  obvious in both themes and while a send is in flight. */
export function Composer({ value, placeholder, sending, disabled = false, onChange, onSend, onAttach, hint, prefix, meta, variant = "default" }: {
  value: string;
  placeholder: string;
  sending: boolean;
  /** A conversation that cannot be written to yet (a group invite not accepted)
   *  takes the whole box out of service, the classic shell's rule. */
  disabled?: boolean;
  onChange: (v: string) => void;
  onSend: () => void;
  /** When present the box grows the paperclip. The file input lives here, so no
   *  layout repeats the hidden input. */
  onAttach?: (files: FileList) => void;
  hint?: ReactNode;
  /** Prompt glyph before the input (Agentic's ">"). Alphabetical noise, so it
   *  stays out of the a11y tree: the placeholder already names the field. */
  prefix?: ReactNode;
  /** Right-aligned label beside the send button: where this goes. */
  meta?: ReactNode;
  /** The input's type scale: `mono` is the dense prompt bar Agentic types in.
   *  A closed set, so every layout keeps one of two shared scales. */
  variant?: "default" | "mono";
}): JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);
  const busy = sending || disabled;
  return (
    <div className="shrink-0 px-4 pb-4 pt-2">
      <div className={`nui-composer flex items-end gap-2 rounded-2xl px-3 py-2 ring-1 transition-shadow ${busy ? "opacity-80 ring-white/25" : "ring-white/[0.06] focus-within:ring-white/25"}`}>
        {prefix && <span aria-hidden className="shrink-0 self-end pb-1.5 font-mono text-[13px] leading-6 text-[#8a8a8a]">{prefix}</span>}
        <textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={busy}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-busy={sending}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); }
          }}
          className={`max-h-40 min-h-[28px] flex-1 resize-none border-none bg-transparent text-white outline-none placeholder:text-[#8a8a8a] disabled:opacity-70 ${variant === "mono" ? "font-mono text-[13px] leading-6" : "text-[15px] leading-relaxed"}`}
        />
        {meta && <span className="shrink-0 self-end pb-1.5 font-mono text-[11px] text-[#8a8a8a]">{meta}</span>}
        {onAttach && (
          <>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/*,audio/*,video/*,application/pdf,text/*,.zip,.gz"
              aria-label="Attach files"
              className="hidden"
              onChange={(e) => { const list = e.target.files; e.target.value = ""; if (list) onAttach(list); }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              aria-label="Attach files (images over 512 KB are compressed)"
              title="Attach files (images over 512 KB are compressed)"
              className="icon-btn shrink-0 self-end"
            >
              <FiPaperclip size={18} />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onSend}
          disabled={busy || value.trim().length === 0}
          aria-label="Send message"
          title="Send message"
          className="nui-send send-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
        >
          {sending
            ? <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />
            : <FiSend size={18} />}
        </button>
      </div>
      {hint && <div className="px-1 pt-1 text-[11px] text-[#8a8a8a]">{hint}</div>}
    </div>
  );
}

/** Keeps a transcript on its newest message without fighting the reader: a
 *  conversation change jumps to the bottom, otherwise new messages scroll
 *  only while the pane is already near the bottom. `key` must change whenever
 *  the content does; `conv` is the conversation the content belongs to. */
export function useStickToBottom(ref: RefObject<HTMLElement | null>, key: string, conv: string): void {
  const pinned = useRef(true);
  const convRef = useRef(conv);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => { pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96; };
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [ref, conv]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (convRef.current !== conv) { convRef.current = conv; pinned.current = true; }
    if (pinned.current) el.scrollTop = el.scrollHeight;
  }, [ref, key, conv]);
}
