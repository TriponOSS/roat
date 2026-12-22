// Shared New UI leaf primitives. Data in, markup out: no command calls, no
// snapshot reads, no layout chrome, so Bar, Slam and Agentic draw the same
// transcript with the same weights. Anything a layout needs beyond these
// belongs in LayoutProps; anything repeated in two layouts belongs here.
import { useEffect, useRef, type JSX, type ReactNode, type RefObject } from "react";
import { InlineVideo, LazyImage, dataUrl } from "../components";
import { FiFileText, FiSend } from "../icons";
import { fmtBytes } from "../utils";
import type { FileData, Snapshot } from "../types";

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
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>("button, a[href], input, textarea, select, [tabindex]:not([tabindex='-1'])");
    (first ?? panel)?.focus();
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
        className={`${open ? "flex" : "hidden"} ${className}`}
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

/** Attachments render from the payload already in the snapshot; the classic
 *  shell owns downloading, so nothing here pretends to save a file. */
export function FileBlock({ file }: { file: FileData }): JSX.Element {
  if (file.mime.startsWith("image/")) {
    return <div className="mt-1 max-w-[420px]"><LazyImage src={dataUrl(file.mime, file.data_b64)} alt={file.name} /></div>;
  }
  if (file.mime.startsWith("video/")) {
    return <div className="mt-1 max-w-[420px]"><InlineVideo mime={file.mime} b64={file.data_b64} /></div>;
  }
  if (file.mime.startsWith("audio/")) {
    return <audio controls preload="metadata" src={dataUrl(file.mime, file.data_b64)} className="mt-1 w-full max-w-[280px]" />;
  }
  return (
    <div className="mt-1 flex w-fit max-w-full items-center gap-2 rounded-md bg-white/[0.06] px-2.5 py-1.5">
      <FiFileText size={16} className="shrink-0 text-[#a3a3a3]" />
      <span className="truncate text-[13px] text-[#d4d4d4]">{file.name}</span>
      <span className="shrink-0 text-[11px] tnum text-[#8a8a8a]">{fmtBytes(file.size)}</span>
    </div>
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
export function Composer({ value, placeholder, sending, onChange, onSend, hint, prefix, meta, variant = "default" }: {
  value: string;
  placeholder: string;
  sending: boolean;
  onChange: (v: string) => void;
  onSend: () => void;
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
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);
  return (
    <div className="shrink-0 px-4 pb-4 pt-1">
      <div className={`flex items-end gap-2 rounded-lg border bg-[#1a1a1a] px-3 py-2 transition-colors ${sending ? "border-white/25" : "border-white/[0.12] focus-within:border-white/25 focus-within:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_45%,transparent)]"}`}>
        {prefix && <span aria-hidden className="shrink-0 self-end pb-1.5 font-mono text-[13px] leading-6 text-[#8a8a8a]">{prefix}</span>}
        <textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={sending}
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
        <button
          type="button"
          onClick={onSend}
          disabled={sending || value.trim().length === 0}
          aria-label="Send message"
          title="Send message"
          className="send-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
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
