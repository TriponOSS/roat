// Presentational primitives lifted out of App.tsx (avatar, toggle, window chrome, ...).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FiArchive, FiBell, FiCheck, FiCopy, FiCornerUpLeft, FiDownload, FiEdit2, FiFileText, FiMessage, FiPin, FiShare2, FiTrash2, FiUser, FiX } from "./icons";
import { REACTIONS, REACTION_NAMES } from "./emoji";
import { fmtBytes } from "./utils";
import { call } from "./api";
import type { FileData, Msg } from "./types";

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors ${on ? "toggle-on" : "bg-white/15"}`}>
      <span className={`block w-5 h-5 rounded-full shadow transition-transform ${on ? "translate-x-5" : "bg-white"}`} style={on ? { background: "var(--accent-ink)" } : undefined} />
    </button>
  );
}

// Generated 12x12 profile pictures: a symmetric pixel pattern and color
// palette derived deterministically from the user ID (same ID -> same
// picture everywhere, no uploaded image needed).
function seededRng(seedStr: string) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b); h ^= h >>> 16;
  return function next(): number {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
}
function generatedAvatar(userid: string) {
  const rng = seededRng(userid || "?");
  const hue = Math.floor(rng() * 360);
  const hue2 = (hue + 120 + Math.floor(rng() * 120)) % 360;
  const bg = `hsl(${hue} 58% 40%)`;
  const fgA = `hsl(${hue2} 85% 68%)`;
  const fgB = `hsl(${(hue + 180) % 360} 85% 74%)`;
  // One SVG path per color (not one node per pixel) so long chats stay fast.
  const pathA: string[] = [];
  const pathB: string[] = [];
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 6; x++) {
      if (rng() < 0.44) {
        const arr = rng() < 0.72 ? pathA : pathB;
        arr.push(`M${x} ${y}h1v1h-1Z`, `M${11 - x} ${y}h1v1h-1Z`);
      }
    }
  }
  return { bg, paths: [{ fill: fgA, d: pathA.join("") }, { fill: fgB, d: pathB.join("") }] };
}
export function Avatar({ userid, size = 40, picB64, squircle = false }: { name?: string; userid: string; size?: number; picB64?: string; squircle?: boolean }) {
  const { bg, paths } = useMemo(() => generatedAvatar(userid), [userid]);
  const [picLoaded, setPicLoaded] = useState(false);
  useEffect(() => { setPicLoaded(false); }, [picB64]);
  if (picB64) {
    return (
      <span className={`${squircle ? "rounded-full hover:rounded-[14px] transition-[border-radius] duration-150" : "rounded-md"} overflow-hidden shrink-0 select-none inline-block ${picLoaded ? "" : "skeleton"}`} style={{ width: size, height: size }} aria-hidden="true">
        <img src={dataUrl("image/jpeg", picB64)} alt="" loading="lazy" onLoad={() => setPicLoaded(true)} className={`object-cover block transition-opacity duration-200 ${picLoaded ? "opacity-100" : "opacity-0"}`} style={{ width: size, height: size }} />
      </span>
    );
  }
  return (
    <span className={`${squircle ? "rounded-full hover:rounded-[14px] transition-[border-radius] duration-150" : "rounded-md"} overflow-hidden shrink-0 select-none inline-block`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" style={{ display: "block" }}>
        <rect x={0} y={0} width={12} height={12} fill={bg} />
        {paths.map((p, i) => (p.d ? (<path key={i} d={p.d} fill={p.fill} />) : null))}
      </svg>
    </span>
  );
}

export function dataUrl(mime: string, b64: string): string {
  let s = b64.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return `data:${mime};base64,${s}`;
}

// Canvas matrix rain (identity card + optional chat wallpaper). Pauses when
// the tab is hidden and respects prefers-reduced-motion.
export function MatrixRain({ className = "", speed = 1, interval = 50 }: { className?: string; speed?: number; interval?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const chars = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ01<>/#$%&ROAT";
    let w = 0;
    let h = 0;
    let font = 14;
    let cols: { y: number; s: number }[] = [];
    let raf = 0;
    let running = false;
    let inView = true;
    let last = 0;
    let focused = document.hasFocus();
    const onFocus = () => { focused = true; };
    const onBlur = () => { focused = false; };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(r.width));
      canvas.height = Math.max(1, Math.round(r.height));
      w = canvas.width;
      h = canvas.height;
      font = w < 340 ? 11 : 14;
      const n = Math.max(1, Math.floor(w / (font * 0.62)));
      cols = Array.from({ length: n }, () => ({ y: Math.random() * h, s: 0.4 + Math.random() * 0.9 }));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    if ((window as unknown as { __roatLowEnd?: boolean }).__roatLowEnd || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      ctx.font = `${font}px monospace`;
      for (let i = 0; i < cols.length; i++) {
        for (let k = 0; k < 9; k++) {
          ctx.fillStyle = `rgba(60,255,140,${0.5 - k * 0.05})`;
          ctx.fillText(chars[(Math.random() * chars.length) | 0], i * font * 0.62, (cols[i].y + k * font) % Math.max(1, h));
        }
      }
      return () => { ro.disconnect(); window.removeEventListener("focus", onFocus); window.removeEventListener("blur", onBlur); };
    }
    const tick = (t: number) => {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      if (!focused || document.visibilityState !== "visible" || t - last < interval) return;
      last = t;
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,0.14)";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ctx.font = `${font}px monospace`;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const x = i * font * 0.62;
        ctx.fillStyle = "rgba(110,255,165,0.9)";
        ctx.fillText(chars[(Math.random() * chars.length) | 0], x, c.y);
        ctx.fillStyle = "rgba(40,200,110,0.4)";
        ctx.fillText(chars[(Math.random() * chars.length) | 0], x, c.y - font);
        c.y += font * 0.9 * c.s * speed;
        if (c.y > h && Math.random() > 0.975) c.y = 0;
      }
    };
    const stop = () => { running = false; cancelAnimationFrame(raf); };
    const start = () => { if (running || document.hidden || !inView) return; running = true; raf = requestAnimationFrame(tick); };
    const onVis = () => { if (document.hidden) stop(); else start(); };
    document.addEventListener("visibilitychange", onVis);
    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((es) => { inView = es[0]?.isIntersecting ?? true; if (inView) start(); else stop(); }) : null;
    io?.observe(canvas);
    start();
    return () => { stop(); ro.disconnect(); io?.disconnect(); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", onFocus); window.removeEventListener("blur", onBlur); };
  }, [speed, interval]);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

// The identity / share card, styled like a credit card with a matrix-rain
// background, EMV chip, contactless waves and your 12x12 generated avatar.
export function IdentityCard({ name, userid, senderKeyId, picB64 }: { name: string; userid: string; senderKeyId?: string; picB64?: string }) {
  const num = (userid.replace(/^roat1/, "").toUpperCase().match(/.{1,4}/g) ?? []).slice(0, 6).join("   ");
  return (
    <div className="credit-card relative w-full max-w-[430px] aspect-[1.586] rounded-2xl overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.4)] ring-1 ring-emerald-300/20 text-left select-none shrink-0" style={{ background: "#0a1f11" }}>
      <MatrixRain className="absolute inset-0 w-full h-full opacity-55" />
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.25), transparent 35%, transparent 65%, rgba(0,0,0,0.45))" }} />
      <div className="relative h-full flex flex-col justify-between p-5 sm:p-6 text-white">
        <div className="flex items-start justify-between">
          <span className="font-display font-semibold text-[20px] tracking-[0.22em] leading-none">ROAT</span>
          <span className="flex flex-col items-end gap-1">
            <svg width="22" height="16" viewBox="0 0 22 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="text-emerald-200/90"><path d="M3 3a7 7 0 010 10" /><path d="M7.5 1a11 11 0 010 14" /><path d="M12 -1a15 15 0 010 18" /></svg>
            <span className="text-[9px] font-semibold tracking-[0.3em] text-emerald-300/90">SEALED · E2E</span>
          </span>
        </div>
        <div className="flex items-end justify-between">
          <div className="w-11 h-8 rounded-md relative overflow-hidden shrink-0" style={{ background: "linear-gradient(135deg,#f0d48a,#c9a13f)" }}>
            <div className="absolute inset-x-0 top-1/2 h-px bg-black/30" />
            <div className="absolute inset-y-0 left-1/2 w-px bg-black/30" />
            <div className="absolute inset-1.5 rounded-[3px] border border-black/25" />
          </div>
          <div className="rounded-xl overflow-hidden ring-2 ring-emerald-200/40 shadow-lg"><Avatar name={name} userid={userid} size={44} picB64={picB64} /></div>
        </div>
        <div>
          <p className="font-mono text-[12.5px] sm:text-[13.5px] leading-[1.75] tracking-[0.14em] text-emerald-50/95 break-words m-0" style={{ textShadow: "0 1px 8px rgba(0,0,0,0.7)" }}>{num || "—"}</p>
        </div>
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[8.5px] font-semibold tracking-[0.28em] text-emerald-200/60 m-0">CARD HOLDER</p>
            <p className="font-display font-semibold text-[15px] tracking-wide m-0 truncate uppercase">{name.trim() || "ROAT USER"}</p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-[8.5px] font-semibold tracking-[0.28em] text-emerald-200/60 m-0">SIGNER KEY</p>
            <p className="font-mono text-[11px] m-0 text-emerald-50/90">{senderKeyId ? `${senderKeyId.slice(0, 6)}…` : "—"}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// Custom window chrome (decorations are off): draggable title strip with
// minimize / maximize / close. Renders nothing outside Tauri (browser dev).
export function WindowChrome({ className = "" }: { className?: string }) {
  const [maxed, setMaxed] = useState(false);
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  useEffect(() => {
    if (!isTauri) return;
    const win = getCurrentWindow();
    let alive = true;
    const upd = () => { void win.isMaximized().then((v) => { if (alive) setMaxed(v); }).catch(() => undefined); };
    upd();
    window.addEventListener("resize", upd);
    return () => { alive = false; window.removeEventListener("resize", upd); };
  }, [isTauri]);
  if (!isTauri) return null;
  const toggleMax = () => { const w = getCurrentWindow(); void w.toggleMaximize().then(() => w.isMaximized().then(setMaxed)).catch(() => undefined); };
  return (
    <div className={`winchrome h-9 shrink-0 flex items-center relative select-none ${className}`}>
      <div className="flex items-center gap-2 pl-3 pr-1 pointer-events-none shrink-0">
        <img src="/logo.png" alt="" className="w-4 h-4 rounded-[4px]" />
        <span className="text-[12px] font-semibold tracking-wide">roat</span>
      </div>
      <div className="flex-1 self-stretch" data-tauri-drag-region onDoubleClick={toggleMax} />
      <div className="flex items-stretch self-stretch shrink-0">
        <button className="win-btn" title="Minimize" aria-label="Minimize window" onClick={() => void getCurrentWindow().minimize().catch(() => undefined)}><span className="block w-3 h-[1.5px] bg-current rounded" /></button>
        <button className="win-btn" title={maxed ? "Restore" : "Maximize"} aria-label="Maximize window" onClick={toggleMax}><span className="block w-[11px] h-[11px] rounded-[2px] border-[1.5px] border-current" /></button>
        <button className="win-btn win-close" title="Close" aria-label="Close window" onClick={() => void getCurrentWindow().close().catch(() => undefined)}><FiX size={15} /></button>
      </div>
    </div>
  );
}

// Message image with a shimmer skeleton placeholder until it decodes.
export function LazyImage({ src, alt, onClick }: { src: string; alt: string; onClick?: () => void }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <span className={`relative inline-block rounded-md overflow-hidden ${loaded ? "" : "skeleton"}`} style={loaded ? undefined : { minWidth: 150, minHeight: 95 }}>
      <img src={src} alt={alt} loading="lazy" onLoad={() => setLoaded(true)} onClick={onClick} className={`rounded-md max-w-full max-h-80 object-contain transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"} ${onClick ? "cursor-pointer" : ""}`} />
    </span>
  );
}

// Inline video attachment, played in place like audio. Blob URL instead of
// a data: URL: some WebViews buffer data: videos whole-file and break
// seeking, blobs stream/seek normally. Revoked on unmount.
export function InlineVideo({ mime, b64 }: { mime: string; b64: string }) {
  const url = useMemo(() => {
    try {
      const bin = atob(b64.replace(/\s/g, ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return URL.createObjectURL(new Blob([bytes], { type: mime }));
    } catch {
      return dataUrl(mime, b64);
    }
  }, [mime, b64]);
  useEffect(() => () => { if (url.startsWith("blob:")) URL.revokeObjectURL(url); }, [url]);
  return (
    <video
      controls
      preload="metadata"
      playsInline
      src={url}
      onDoubleClick={(e) => e.stopPropagation()}
      className="block w-full max-w-[420px] max-h-72 rounded-md my-1 bg-black"
    />
  );
}

// ---------------------------------------------------------------------------
// Lazy attachments. The snapshot ships each `FileData` with an empty
// `data_b64` and the address of the message it came from (stamped by
// `normalizeSnapshot`), so one attachment's bytes are fetched on demand, once
// per attachment for the session. `AttachmentView` is the single renderer both
// shells use; a message the composer already holds bytes for (a just-picked
// file or its echo) renders from them with no round-trip.

type AttachmentState =
  | { status: "ready"; b64: string }
  | { status: "loading" }
  | { status: "error"; error: string };

// Address -> in-flight fetch. A rejection is evicted so a retry (or a remount)
// refetches instead of replaying one failure for the rest of the session.
const attachmentFetches = new Map<string, Promise<string>>();

function attachmentKey(conv?: string, msgId?: string, index = 0): string {
  return `${conv ?? ""}\u0000${msgId ?? ""}\u0000${index}`;
}

function fetchAttachment(key: string, conv: string, msgId: string, index: number): Promise<string> {
  let pending = attachmentFetches.get(key);
  if (!pending) {
    pending = call<string>("get_attachment", { conv, msgId, index }).catch((e) => {
      attachmentFetches.delete(key);
      throw e;
    });
    attachmentFetches.set(key, pending);
  }
  return pending;
}

/** One attachment's bytes: the inline copy when the message already carries
 *  them, otherwise a cached on-demand fetch addressed by (conv, msgId, index). */
export function useAttachment(file: FileData): { state: AttachmentState; reload: () => void } {
  const conv = file.conv;
  const msgId = file.msgId;
  const index = file.index ?? 0;
  const key = attachmentKey(conv, msgId, index);
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<AttachmentState>(() =>
    file.data_b64 ? { status: "ready", b64: file.data_b64 } : { status: "loading" },
  );
  useEffect(() => {
    if (file.data_b64) {
      setState({ status: "ready", b64: file.data_b64 });
      return;
    }
    if (conv === undefined || msgId === undefined) {
      setState({ status: "error", error: "attachment has no source to load from" });
      return;
    }
    let live = true;
    setState({ status: "loading" });
    fetchAttachment(key, conv, msgId, index).then(
      (b64) => {
        if (live) setState(typeof b64 === "string" ? { status: "ready", b64 } : { status: "error", error: "attachment unavailable" });
      },
      (e) => {
        if (live) setState({ status: "error", error: String(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [key, conv, msgId, index, file.data_b64, nonce]);
  return { state, reload: () => { attachmentFetches.delete(key); setNonce((n) => n + 1); } };
}

/** The one attachment renderer: a real name/size row while the bytes load, an
 *  in-place error with retry if they fail, and the image / video / audio / file
 *  row once they arrive. `onImageOpen` receives the resolved bytes, so a
 *  shell's own viewer never fetches a second time. */
export function AttachmentView({ file, onDownload, onImageOpen }: {
  file: FileData;
  onDownload?: () => void;
  onImageOpen?: (b64: string) => void;
}) {
  const { state, reload } = useAttachment(file);
  if (state.status !== "ready") {
    const failed = state.status === "error";
    return (
      <div className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 ${failed ? "bg-red-500/10" : "bg-white/[0.07]"}`} title={failed ? state.error : undefined}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#e5e5e5]"><FiFileText size={18} /></span>
        <span className="flex min-w-0 flex-1 flex-col">
          <strong className="truncate text-sm">{file.name}</strong>
          <span className="text-xs text-[#a3a3a3]">{fmtBytes(file.size)}</span>
        </span>
        {failed
          ? <button type="button" className="shrink-0 text-xs text-red-300 underline" onClick={reload}>Retry</button>
          : <span className="shrink-0 text-xs text-[#a3a3a3]">Loading…</span>}
      </div>
    );
  }
  const { b64 } = state;
  if (file.mime.startsWith("image/")) {
    return <LazyImage src={dataUrl(file.mime, b64)} alt={file.name} onClick={onImageOpen ? () => onImageOpen(b64) : undefined} />;
  }
  if (file.mime.startsWith("video/")) {
    return <InlineVideo mime={file.mime} b64={b64} />;
  }
  if (file.mime.startsWith("audio/")) {
    return <audio controls preload="metadata" src={dataUrl(file.mime, b64)} className="w-full max-w-[280px]" />;
  }
  const row = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#e5e5e5]"><FiFileText size={18} /></span>
      <span className="flex min-w-0 flex-1 flex-col">
        <strong className="truncate text-sm">{file.name}</strong>
        <span className="text-xs text-[#a3a3a3]">{fmtBytes(file.size)}</span>
      </span>
      {onDownload && <FiDownload size={17} className="shrink-0 text-[#d4d4d4]" />}
    </>
  );
  return onDownload
    ? <button type="button" onClick={onDownload} title={`Download ${file.name}`} className="flex w-full items-center gap-3 rounded-md bg-white/[0.07] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.12]">{row}</button>
    : <div className="flex w-full items-center gap-3 rounded-md bg-white/[0.06] px-3 py-2.5">{row}</div>;
}

// Inline spoiler: blurred until clicked (Discord-style ||text||).
export function Spoiler({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={open ? "Hide spoiler" : "Reveal spoiler"}
      onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      className={`spoiler ${open ? "spoiler-open" : ""} font-[inherit] text-inherit border-0`}
      title={open ? "Click to hide spoiler" : "Click to reveal spoiler"}
    >{children}</button>
  );
}

export function Rings({ small = false }: { small?: boolean }) {
  const rings = small ? ["inset-0", "inset-3", "inset-6"] : ["inset-0", "inset-6", "inset-12", "inset-[72px]"];
  return (
    <div className={`relative ${small ? "w-28 h-28" : "w-72 h-72"} pointer-events-none select-none`} aria-hidden="true">
      {rings.map((r) => (<span key={r} className={`absolute ${r} rounded-full border border-white/[0.05]`} />))}
      <span className="absolute left-1/2 top-1/2 w-2 h-2 -ml-1 -mt-1 rounded-full bg-[#e5e5e5]" />
    </div>
  );
}

export function ReactionChips({ m, below = false, onToggle }: { m: Msg; below?: boolean; onToggle: (emoji: string) => void }) {
  const byEmoji = new Map<string, number>();
  for (const em of Object.values(m.reactions ?? {})) byEmoji.set(em, (byEmoji.get(em) ?? 0) + 1);
  if (byEmoji.size === 0) return null;
  return (
    <div className={below ? "flex gap-1 mt-1.5" : "absolute -bottom-2.5 right-2 flex gap-1 z-10"}>
      {[...byEmoji.entries()].map(([em, count]) => (
        <button
          key={em}
          onClick={() => onToggle(em)}
          aria-label={`Reaction ${em}, ${count}`}
          className="bg-[#262626] ring-1 ring-white/10 rounded px-1.5 py-0.5 text-xs shadow flex items-center gap-1 hover:bg-[#2f3f52]"
        >
          <span>{em}</span><span className="font-semibold text-[#d4d4d4]">{count}</span>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overlays extracted from App.tsx. CtxMenuOverlay is deliberately dumb: all
// stateful actions arrive as callbacks (`a`) so App keeps owning the state.

export interface CtxMenuActions {
  close: () => void;
  react: (emoji: string) => void;
  reply: () => void;
  forward: () => void;
  copyMsg: () => void;
  pinMsg: () => void;
  toggleStar: () => void;
  editMsg: () => void;
  downloadMsg: () => void;
  deleteMsg: () => void;
  openConv: () => void;
  viewProfile: () => void;
  togglePinChat: () => void;
  toggleArchive: () => void;
  toggleMute: () => void;
  markRead: () => void;
  copyTranscript: () => void;
  deleteChat: () => void;
}

const ctxItem = "flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full";

export function CtxMenuOverlay({ menu, entry, reactionBusy, deleteArmed, a }: {
  menu: NonNullable<import("./types").CtxMenu>;
  entry: import("./types").Entry | undefined;
  reactionBusy: boolean;
  deleteArmed: boolean;
  a: CtxMenuActions;
}) {
  const m = menu.msg;
  return (<>
    <div aria-hidden="true" className="fixed inset-0 z-40" onClick={a.close} onContextMenu={(e) => { e.preventDefault(); a.close(); }} />
    <div role="dialog" aria-modal="true" aria-label={menu.kind === "msg" ? "Message actions" : "Chat actions"} className="fixed z-50 w-[224px] bg-[#242424] rounded-md shadow-2xl ring-1 ring-white/10 p-1.5 flex flex-col fade-in" style={{ left: Math.min(menu.x, window.innerWidth - 236), top: Math.min(menu.y, window.innerHeight - 360) }}>
      {menu.kind === "msg" && m && (<>
        <div className="flex flex-wrap items-center justify-center gap-1 py-1.5 border-b border-white/[0.06] mb-1">
          {REACTIONS.map((em) => (
            <button key={em} className="text-xl rounded px-1 hover:bg-white/10 transition-colors" disabled={reactionBusy} aria-label={`React with ${REACTION_NAMES[em] ?? em}`} title={`React with ${REACTION_NAMES[em] ?? em}`} onClick={() => a.react(em)}>{em}</button>
          ))}
        </div>
        <button className={ctxItem} onClick={a.reply}><FiCornerUpLeft size={15} /> Reply</button>
        <button className={ctxItem} onClick={a.forward}><FiShare2 size={15} /> Forward</button>
        <button className={ctxItem} onClick={a.copyMsg}><FiCopy size={15} /> Copy text</button>
        <button className={ctxItem} onClick={a.pinMsg}><FiPin size={15} /> Pin to chat</button>
        <button className={ctxItem} onClick={a.toggleStar}>{m.starred ? "★ Unstar message" : "★ Star message"}</button>
        {m.dir === "out" && !m.deleted && (
          <button className={ctxItem} onClick={a.editMsg}><FiEdit2 size={15} /> Edit</button>
        )}
        {m.file && (
          <button className={ctxItem} onClick={a.downloadMsg}><FiDownload size={15} /> Download file</button>
        )}
        {m.dir === "out" && (
          <button className={`${ctxItem} text-[#ff8a7a]`} onClick={a.deleteMsg}><FiTrash2 size={15} /> {deleteArmed ? "Tap again to delete" : "Delete"}</button>
        )}
      </>)}
      {menu.kind === "chat" && entry && (<>
        <button className={ctxItem} onClick={a.openConv}><FiMessage size={15} /> Open chat</button>
        <button className={ctxItem} onClick={a.viewProfile}><FiUser size={15} /> View profile</button>
        <button className={ctxItem} onClick={a.togglePinChat}><FiPin size={15} /> {entry.pinned ? "Unpin chat" : "Pin chat"}</button>
        <button className={ctxItem} onClick={a.toggleArchive}><FiArchive size={15} /> {entry.archived ? "Unarchive chat" : "Archive chat"}</button>
        <button className={ctxItem} onClick={a.toggleMute}><FiBell size={15} /> {entry.muted ? "Unmute chat" : "Mute chat"}</button>
        <button className={ctxItem} onClick={a.markRead}><FiCheck size={15} /> Mark as read</button>
        <button className={ctxItem} onClick={a.copyTranscript}><FiCopy size={15} /> Copy transcript</button>
        <button className={`${ctxItem} text-[#ff8a7a]`} onClick={a.deleteChat}><FiTrash2 size={15} /> Delete chat</button>
      </>)}
    </div>
  </>);
}

export function LightboxOverlay({ lightbox, onClose, onDownload }: {
  lightbox: { src: string; name: string; size: number; conv: string; msgId: string };
  onClose: () => void;
  onDownload: () => void;
}) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Image viewer" className="fixed inset-0 z-[90] bg-black/90 flex flex-col items-center justify-center p-6" onClick={onClose}>
      <img src={lightbox.src} alt={lightbox.name} className="lightbox-in max-h-[80vh] max-w-[92vw] object-contain rounded-md shadow-2xl" onClick={(e) => e.stopPropagation()} />
      <div className="flex items-center gap-3 mt-4" onClick={(e) => e.stopPropagation()}>
        <span className="text-sm text-[#d4d4d4] font-mono">{lightbox.name} - {fmtBytes(lightbox.size)}</span>
        <button className="btn" onClick={onDownload}><FiDownload size={15} /> Download</button>
        <button autoFocus className="icon-btn" onClick={onClose} aria-label="Close image viewer"><FiX size={18} /></button>
      </div>
    </div>
  );
}
