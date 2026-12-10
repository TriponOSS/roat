import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense, type ComponentProps, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { HugeiconsIcon } from "@hugeicons/react";
const QRCodeLazy = lazy(() => import("react-qr-code"));
import {
  Archive01Icon, ArrowTurnBackwardIcon, BellIcon, Cancel01Icon, Copy01Icon, Delete01Icon, Download01Icon,
  CheckIcon, Edit02Icon, File01Icon, GlobeIcon, InformationCircleIcon, LockIcon, Message01Icon, Mic01Icon, MoreHorizontalIcon, PaperclipIcon, PinIcon,
  PlusIcon, RefreshCwIcon, Search01Icon, SentIcon, Setting06Icon, Share01Icon, Shield01Icon,
  SlidersHorizontalIcon, SmileIcon, Upload01Icon, UserAdd01Icon, UserGroupIcon, UserIcon, ViewIcon,
} from "@hugeicons/core-free-icons";

// Hugeicons adapters keeping the Fi* call sites (size prop) unchanged.
type HugeIconData = ComponentProps<typeof HugeiconsIcon>["icon"];
function makeIcon(IconData: HugeIconData) {
  return function Icon({ size = 18, className }: { size?: number; className?: string }) {
    const s = size <= 17 ? 16 : size <= 20 ? 18 : size;
    return <HugeiconsIcon icon={IconData} size={s} strokeWidth={1.5} className={className} />;
  };
}
const FiArchive = makeIcon(Archive01Icon);
const FiBell = makeIcon(BellIcon);
const FiMic = makeIcon(Mic01Icon);
const FiCopy = makeIcon(Copy01Icon);
const FiCornerUpLeft = makeIcon(ArrowTurnBackwardIcon);
const FiDownload = makeIcon(Download01Icon);
const FiEdit2 = makeIcon(Edit02Icon);
const FiEye = makeIcon(ViewIcon);
const FiFileText = makeIcon(File01Icon);
const FiGlobe = makeIcon(GlobeIcon);
const FiInfo = makeIcon(InformationCircleIcon);
const FiLock = makeIcon(LockIcon);
const FiPaperclip = makeIcon(PaperclipIcon);
const FiPin = makeIcon(PinIcon);
const FiPlus = makeIcon(PlusIcon);
const FiRefreshCw = makeIcon(RefreshCwIcon);
const FiSearch = makeIcon(Search01Icon);
const FiSend = makeIcon(SentIcon);
const FiSettings = makeIcon(Setting06Icon);
const FiShare2 = makeIcon(Share01Icon);
const FiShield = makeIcon(Shield01Icon);
const FiSliders = makeIcon(SlidersHorizontalIcon);
const FiSmile = makeIcon(SmileIcon);
const FiTrash2 = makeIcon(Delete01Icon);
const FiUpload = makeIcon(Upload01Icon);
const FiUser = makeIcon(UserIcon);
const FiUserPlus = makeIcon(UserAdd01Icon);
const FiUsers = makeIcon(UserGroupIcon);
const FiX = makeIcon(Cancel01Icon);
const FiCheck = makeIcon(CheckIcon);
const FiMessage = makeIcon(Message01Icon);
const FiMoreHorizontal = makeIcon(MoreHorizontalIcon);

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors ${on ? "toggle-on" : "bg-white/15"}`}>
      <span className={`block w-5 h-5 rounded-full shadow transition-transform ${on ? "translate-x-5" : "bg-white"}`} style={on ? { background: "var(--accent-ink)" } : undefined} />
    </button>
  );
}

const SETTINGS_GROUPS: { label: string; items: { id: SettingsTab; label: string; icon: typeof FiUser }[] }[] = [
  { label: "Account", items: [
    { id: "general", label: "General", icon: FiUser },
    { id: "lock", label: "App lock", icon: FiLock },
    { id: "security", label: "Security", icon: FiShield },
  ] },
  { label: "Interface", items: [
    { id: "appearance", label: "Appearance", icon: FiEye },
    { id: "chats", label: "Chats", icon: FiMessage },
    { id: "notifications", label: "Notifications", icon: FiBell },
    { id: "gifs", label: "GIFs", icon: FiSmile },
  ] },
  { label: "Network", items: [
    { id: "network", label: "Network", icon: FiGlobe },
  ] },
  { label: "Application", items: [
    { id: "advanced", label: "Advanced", icon: FiSliders },
    { id: "updates", label: "Updates", icon: FiRefreshCw },
    { id: "about", label: "About", icon: FiInfo },
  ] },
];

const TAB_KEYWORDS: Record<SettingsTab, string> = {
  general: "name profile picture photo avatar",
  appearance: "theme accent color font wallpaper bubble amoled dark light text size",
  chats: "wallpaper bubbles ticks density layout width messages reading compact",
  notifications: "alerts sound pop desktop preview mentions bell",
  gifs: "gif tenor picker sticker animated",
  lock: "pin app lock auto lock timeout password",
  network: "relay hub node nodes hubs server servers mailbox directory ping",
  security: "keys fingerprints device unlock seed phrase recovery fingerprint",
  advanced: "backup export import forget delete account data restore",
  updates: "version update upgrade github release",
  about: "version diagnostics info build",
};

function settingsMatches(it: { id: SettingsTab; label: string }, rawQ: string): boolean {
  const q = rawQ.trim().toLowerCase();
  if (!q) return true;
  return it.label.toLowerCase().includes(q)
    || SETTINGS_META[it.id].desc.toLowerCase().includes(q)
    || (TAB_KEYWORDS[it.id] ?? "").includes(q);
}

const SETTINGS_META: Record<SettingsTab, { title: string; desc: string }> = {
  general: { title: "General", desc: "Your display name and how people find you." },
  appearance: { title: "Appearance", desc: "Theme and text size across the app." },
  chats: { title: "Chats", desc: "Wallpaper, bubbles and ticks inside conversations." },
  notifications: { title: "Notifications", desc: "Desktop alerts for incoming messages and friend requests." },
  gifs: { title: "GIFs", desc: "GIF picker provider and your API key." },
  lock: { title: "App lock", desc: "PIN lock and auto-lock for this device." },
  network: { title: "Network", desc: "Relay nodes that carry your sealed mailboxes." },
  security: { title: "Security", desc: "Keys, fingerprints and device unlock." },
  advanced: { title: "Advanced", desc: "Backup, import and forget this account." },
  updates: { title: "Updates", desc: "App version and update checks from GitHub releases." },
  about: { title: "About", desc: "About roat and this build." },
};

interface Contact { userid: string; name: string; pending?: boolean; pic_b64?: string; recipient_key_id?: string; sender_key_id?: string; relay_addr?: string | null; relay_state?: string }
interface GroupMemberDetail { userid: string; recipient_key_id: string; sender_key_id: string; pic_b64?: string }
interface Group { group_id: string; name: string; accepted: boolean; members: string[]; members_detail?: GroupMemberDetail[]; owner_userid: string; revision: number; relay_state?: string }
interface Rack { rack_id: string; name: string; owner_userid: string; revision: number; accepted: boolean; members: string[]; members_detail?: { userid: string; pic_b64?: string }[]; groups: { group_id: string; name: string; category?: string }[]; pic_b64?: string; description?: string; default_group_id?: string; created_ms?: number }
interface InvitePreview { kind: string; id: string; name: string; owner_userid: string; owner_name: string; nodes: string[]; member_count: number; revision: number; already_known: boolean; accepted: boolean }
interface FriendRequest { userid: string; name: string; ts: number; pic_b64?: string; recipient_key_id?: string; sender_key_id?: string }
interface GifItem { preview: string; full: string; title: string }
interface FileData { name: string; mime: string; size: number; data_b64: string }
interface Msg {
  id: string; dir: string; from_userid?: string; ts: number; body: string;
  delivered: boolean; sent?: boolean; read: boolean;
  reply_to?: string; reply_from?: string; reply_body?: string; forward_from?: string;
  file?: FileData; reactions?: Record<string, string>; edited?: boolean; deleted?: boolean; mentions?: string[]; read_by?: string[]; pending?: boolean; starred?: boolean;
}
interface Snapshot {
  unlocked: boolean; has_saved: boolean; auth_mode?: string;
  userid?: string; display_name?: string;
  recipient_key_id?: string; sender_key_id?: string;
  contacts?: Contact[]; groups?: Group[];
  history?: Record<string, Msg[]>;
  outbox_len?: number; nodes?: string[]; hubs?: string[];
  node_status?: { addr: string; state: "ok" | "err" | "unknown"; error?: string | null; at_ms: number }[];
  discovered?: { addr: string; type: string; capacity: number; region: string }[];
  pinned?: string[]; archived?: string[]; muted?: string[]; typing?: string[]; auto_available?: boolean;
  friend_requests?: FriendRequest[];
  profile_pic_b64?: string;
  racks?: Rack[];
  ui_locked?: boolean; lock_enabled?: boolean; lock_timeout_sec?: number;
  drafts?: Record<string, string>;
}
interface PendingFile { name: string; mime: string; size: number; data_b64: string }
interface Entry {
  conv: string; title: string; avatarId: string; isGroup: boolean;
  last?: Msg; unread: number; pinned: boolean; archived: boolean; muted?: boolean;
  group?: Group; contact?: Contact; relayState?: string;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(cmd, args);
}
function shortId(id: string): string {
  return id.length > 18 ? `${id.slice(0, 10)}...${id.slice(-6)}` : id;
}
function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function fmtListTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(ts);
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "2-digit", month: "short" });
}
function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
function dayLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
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
function Avatar({ userid, size = 40, picB64 }: { name?: string; userid: string; size?: number; picB64?: string }) {
  const { bg, paths } = useMemo(() => generatedAvatar(userid), [userid]);
  const [picLoaded, setPicLoaded] = useState(false);
  useEffect(() => { setPicLoaded(false); }, [picB64]);
  if (picB64) {
    return (
      <span className={`rounded-md overflow-hidden shrink-0 select-none inline-block ${picLoaded ? "" : "skeleton"}`} style={{ width: size, height: size }} aria-hidden="true">
        <img src={dataUrl("image/jpeg", picB64)} alt="" loading="lazy" onLoad={() => setPicLoaded(true)} className={`object-cover block transition-opacity duration-200 ${picLoaded ? "opacity-100" : "opacity-0"}`} style={{ width: size, height: size }} />
      </span>
    );
  }
  return (
    <span className="rounded-md overflow-hidden shrink-0 select-none inline-block" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" style={{ display: "block" }}>
        <rect x={0} y={0} width={12} height={12} fill={bg} />
        {paths.map((p, i) => (p.d ? (<path key={i} d={p.d} fill={p.fill} />) : null))}
      </svg>
    </span>
  );
}
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function isNewerVersion(latest: string, current: string): boolean {
  // Strip any -prerelease/+build suffix so "0.6.5-beta1" compares as 0.6.5
  // (the backend does the authoritative compare before installing).
  const core = (s: string) => s.trim().replace(/^v/, "").split(/[-+]/)[0];
  const a = core(latest).split(".").map((n) => parseInt(n, 10) || 0);
  const b = core(current).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}
// Attachment payloads are stored base64url, but <img> data URLs need the
// standard alphabet — WebKitGTK (Linux) rejects `-`/`_` in data URLs while
// Chromium (Windows) accepts them. Normalize here at render time.
function mediaKind(url: string): "image" | "video" | null {
  try {
    const u = new URL(url.startsWith("www.") ? `https://${url}` : url);
    const p = u.pathname.toLowerCase();
    if (/\.(gif|png|jpe?g|webp|avif)$/.test(p)) return "image";
    if (/\.(mp4|webm|mov)$/.test(p)) return "video";
  } catch { /* not a URL */ }
  return null;
}
function dataUrl(mime: string, b64: string): string {
  let s = b64.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return `data:${mime};base64,${s}`;
}
const SKIN_TONES = ["", "🏻", "🏼", "🏽", "🏾", "🏿"];
const TONE_RANGES: [number, number][] = [[0x261d, 0x261d], [0x270a, 0x270d], [0x1f385, 0x1f385], [0x1f3c3, 0x1f3c4], [0x1f3ca, 0x1f3cb], [0x1f442, 0x1f443], [0x1f446, 0x1f450], [0x1f466, 0x1f478], [0x1f47c, 0x1f47c], [0x1f481, 0x1f483], [0x1f485, 0x1f487], [0x1f4aa, 0x1f4aa], [0x1f574, 0x1f575], [0x1f57a, 0x1f57a], [0x1f590, 0x1f596], [0x1f645, 0x1f64f], [0x1f6a3, 0x1f6a3], [0x1f6b4, 0x1f6b6], [0x1f6c0, 0x1f6c0], [0x1f918, 0x1f91f], [0x1f926, 0x1f926], [0x1f92f, 0x1f932], [0x1f933, 0x1f93a], [0x1f93c, 0x1f945], [0x1f94b, 0x1f94c], [0x1f9d1, 0x1f9d1], [0x1faf3, 0x1faf6]];
function withTone(em: string, tone: string): string {
  if (!tone) return em;
  const base = em.replace(/︎/g, "");
  const cps = [...base];
  if (cps.length !== 1) return em;
  const cp = cps[0].codePointAt(0) ?? 0;
  return TONE_RANGES.some(([a, b]) => cp >= a && cp <= b) ? base + tone : em;
}
const EMOJI_CAT_ICONS: Record<string, string> = { Smileys: "😀", Gestures: "👋", Hands: "✋", Hearts: "❤️", Animals: "🐶", Nature: "🌹", Food: "🍕", Activities: "⚽", Travel: "🚗", Objects: "📱", Symbols: "🔣", Vibes: "💀" };
function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(v.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hexMix(a: string, b: string, wA: number): string {
  const [r1, g1, b1] = hexRgb(a);
  const [r2, g2, b2] = hexRgb(b);
  const m = (x: number, y: number) => Math.round(x * wA + y * (1 - wA));
  return `#${[m(r1, r2), m(g1, g2), m(b1, b2)].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}
function inkFor(hex: string): string {
  const [r, g, b] = hexRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#111111" : "#ffffff";
}
interface AccentPreset { id: string; name: string; accent: string; ink: string; own: string; ownLight: string }
const FONT_OPTIONS: { id: string; name: string; stack: string }[] = [
  { id: "manrope", name: "Manrope", stack: '"Manrope", ui-sans-system, system-ui, sans-serif' },
  { id: "system", name: "System", stack: 'ui-sans-system, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: "serif", name: "Serif", stack: 'Georgia, "Times New Roman", serif' },
  { id: "mono", name: "Mono", stack: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
  { id: "rounded", name: "Rounded", stack: 'ui-rounded, "SF Pro Rounded", "Segoe UI Rounded", system-ui, sans-serif' },
];
const ACCENT_PRESETS: AccentPreset[] = [
  { id: "mono", name: "Mono", accent: "#e5e5e5", ink: "#111111", own: "#3d3d3d", ownLight: "#dcdce2" },
  { id: "matrix", name: "Matrix", accent: "#2fe673", ink: "#04150a", own: "#14532d", ownLight: "#b9f5cd" },
  { id: "violet", name: "Violet", accent: "#a78bfa", ink: "#17102b", own: "#4c3a75", ownLight: "#ddd0ff" },
  { id: "ocean", name: "Ocean", accent: "#38bdf8", ink: "#082f49", own: "#1f4d66", ownLight: "#bfe9ff" },
  { id: "sunset", name: "Sunset", accent: "#fb923c", ink: "#3b1503", own: "#6b3a22", ownLight: "#ffd9b8" },
  { id: "crimson", name: "Crimson", accent: "#f87171", ink: "#330b0b", own: "#6e2b2b", ownLight: "#ffc9c9" },
  { id: "sakura", name: "Sakura", accent: "#f472b6", ink: "#380a22", own: "#6e2a4d", ownLight: "#ffd2e8" },
  { id: "gold", name: "Gold", accent: "#f59e0b", ink: "#3a2403", own: "#6d4c14", ownLight: "#ffe6b3" },
  { id: "teal", name: "Teal", accent: "#2dd4bf", ink: "#04231e", own: "#134f45", ownLight: "#b5f0e6" },
];

// Canvas matrix rain (identity card + optional chat wallpaper). Pauses when
// the tab is hidden and respects prefers-reduced-motion.
function MatrixRain({ className = "", speed = 1, interval = 50 }: { className?: string; speed?: number; interval?: number }) {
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
function IdentityCard({ name, userid, senderKeyId, picB64 }: { name: string; userid: string; senderKeyId?: string; picB64?: string }) {
  const num = (userid.replace(/^roat1/, "").toUpperCase().match(/.{1,4}/g) ?? []).join("   ");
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
            <p className="font-mono text-[11px] m-0 text-emerald-50/90">{senderKeyId ? `${senderKeyId.slice(0, 10)}…` : "—"}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// Custom window chrome (decorations are off): draggable title strip with
// minimize / maximize / close. Renders nothing outside Tauri (browser dev).
function WindowChrome({ className = "" }: { className?: string }) {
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
function LazyImage({ src, alt, onClick }: { src: string; alt: string; onClick?: () => void }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <span className={`relative inline-block rounded-md overflow-hidden ${loaded ? "" : "skeleton"}`} style={loaded ? undefined : { minWidth: 150, minHeight: 95 }}>
      <img src={src} alt={alt} loading="lazy" onLoad={() => setLoaded(true)} onClick={onClick} className={`rounded-md max-w-full max-h-80 object-contain transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"} ${onClick ? "cursor-pointer" : ""}`} />
    </span>
  );
}

// Inline spoiler: blurred until clicked (Discord-style ||text||).
function Spoiler({ children }: { children: ReactNode }) {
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

function Rings({ small = false }: { small?: boolean }) {
  const rings = small ? ["inset-0", "inset-3", "inset-6"] : ["inset-0", "inset-6", "inset-12", "inset-[72px]"];
  return (
    <div className={`relative ${small ? "w-28 h-28" : "w-72 h-72"} pointer-events-none select-none`} aria-hidden="true">
      {rings.map((r) => (<span key={r} className={`absolute ${r} rounded-full border border-white/[0.05]`} />))}
      <span className="absolute left-1/2 top-1/2 w-2 h-2 -ml-1 -mt-1 rounded-full bg-[#e5e5e5]" />
    </div>
  );
}


type Modal = "card" | "add" | "settings" | "info" | "forward" | "group" | "addnode" | "addhub" | "profile" | "rack" | "invite" | null;
type SettingsTab = "general" | "appearance" | "chats" | "notifications" | "gifs" | "lock" | "network" | "security" | "advanced" | "updates" | "about";
type CtxMenu = { x: number; y: number; kind: "msg" | "chat"; conv: string; msg?: Msg } | null;
const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "😡", "🔥", "👏", "💀", "💯"];
const EMOJI_CATS: { name: string; emojis: [string, string][] }[] = [
  { name: "Smileys", emojis: [["😀","grinning face"],["😃","grinning big eyes"],["😄","smiling face"],["😁","beaming"],["😆","laughing squint"],["😅","sweat smile"],["🤣","rofl tears"],["😂","joy tears"],["🙂","slight smile"],["🙃","upside down"],["🫠","melting"],["😉","wink"],["😊","blushing smile"],["😇","angelic"],["🥰","smiling hearts"],["😍","heart eyes"],["🤩","star struck"],["😘","blowing kiss"],["😗","kissing"],["😚","kissing closed eyes"],["😋","yum tongue"],["😛","tongue out"],["😜","winking tongue"],["🤪","zany"],["😝","squinting tongue"],["🤑","money face"],["🤗","hugs"],["🤭","hand over mouth"],["🫢","face with open eyes"],["🫣","peeking"],["🤫","shushing"],["🤔","thinking"],["🫡","saluting"],["🤨","raised eyebrow"],["😐","neutral"],["😑","expressionless"],["😶","faceless"],["😶‍🌫️","in clouds"],["😏","smirk"],["😒","unamused"],["🙄","eye roll"],["😬","grimace"],["😮‍💨","exhaling"],["😌","relieved"],["😔","pensive"],["😪","sleepy face"],["🤤","drooling"],["😴","sleep"],["😷","mask"],["🤒","thermometer"],["🤕","bandage head"],["🤢","nauseated"],["🤮","vomiting"],["🥵","hot face"],["🥶","cold face"],["🥴","woozy"],["😵","dizzy"],["😵‍💫","spiraling"],["🤯","mind blown"],["🤠","cowboy"],["🥳","party face"],["🥸","disguised"],["😎","sunglasses"],["🤓","nerd"],["🧐","monocle"],["😕","confused"],["😟","worried"],["🙁","slightly frowning"],["🫤","sideways mouth"],["😮","surprised open mouth"],["😯","hushed"],["😲","astonished"],["😳","flushed"],["🥺","pleading"],["🥹","holding tears"],["😦","frowning open"],["😧","anguished"],["😨","fearful"],["😰","anxious sweat"],["😥","sad relieved"],["😢","cry"],["😭","loudly crying"],["😱","scream"],["😖","confounded"],["😣","persevering"],["😞","disappointed"],["😓","downcast sweat"],["😩","weary"],["😫","tired"],["🥱","yawning"],["😤","triumph"],["😡","red angry"],["😠","angry"],["🤬","swearing"],["😈","smiling devil"],["👿","angry devil"],["💀","skull"],["💩","poop pile"],["🤡","clown"],["👹","ogre"],["👺","goblin"],["👻","ghost"],["👽","alien"],["🤖","robot"],["😺","smiling cat"],["😸","grinning cat"],["😹","joy cat"],["😻","heart eyes cat"],["😼","wry cat"],["😽","kissing cat"],["🙀","weary cat"],["😿","crying cat"],["😾","pouting cat"]] },
  { name: "Gestures", emojis: [["👍","thumbs up"],["👎","thumbs down"],["👊","fist bump"],["✊","raised fist"],["🤛","left fist"],["🤜","right fist"],["👏","clap"],["🙌","hands up"],["👐","open hands"],["🤲","palms up"],["🤝","handshake"],["🙏","pray folded hands"],["✍️","writing hand"],["💅","nail polish"],["🤳","selfie"],["💪","muscle"],["🦾","mechanical arm"],["🦿","mechanical leg"],["🦵","leg"],["🦶","foot"],["👂","ear"],["🦻","ear with hearing aid"],["👃","nose"],["🧠","brain"],["🫀","anatomical heart"],["🫁","lungs"],["🦷","tooth"],["🦴","bone"],["👀","eyes"],["👁️","eye"],["👁️‍🗨️","eye in bubble speech"],["👅","tongue"],["👄","mouth"],["🫦","biting lip"],["👶","baby"],["🧒","child"],["👦","boy"],["👧","girl"],["🧑","person"],["👱","blond person"],["👨","man"],["🧔","bearded man"],["👨‍🦰","red hair man"],["👨‍🦱","curly hair man"],["👨‍🦳","white hair man"],["👨‍🦲","bald man"],["👩","woman"],["👩‍🦰","red hair woman"],["👩‍🦱","curly hair woman"],["👩‍🦳","white hair woman"],["👩‍🦲","bald woman"],["🧓","older person"],["👴","old man"],["👵","old woman"],["🙍","frowning person"],["🙎","pouting person"],["🙅","gesturing no"],["🙆","gesturing ok"],["💁","tipping hand"],["🙋","raising hand"],["🧏","deaf person"],["🙇","bowing"],["🤦","facepalm"],["🤷","shrugging"],["🧑‍⚕️","health worker"],["🧑‍🎓","student"],["🧑‍🏫","teacher"],["🧑‍🍳","cook"],["🧑‍🌾","farmer"],["🧑‍💻","technologist"],["🧑‍🎨","artist"],["🧑‍🚀","astronaut"],["🧑‍🚒","firefighter"],["👮","police officer"],["🕵️","detective"],["💂","guard"],["🥷","ninja"],["👷","construction worker"],["🫅","person with crown"],["🤴","prince"],["👸","princess"],["👳","person with turban"],["👲","person with skullcap"],["🧕","person with headscarf"],["🤵","person in tuxedo"],["👰","bride with veil"],["🤰","pregnant woman"],["🫃","pregnant man"],["🤱","breastfeeding"],["👼","angel baby"],["🎅","Santa"],["🤶","Mrs Claus"],["🦸","superhero"],["🦹","supervillain"],["🧙","mage"],["🧚","fairy"],["🧛","vampire"],["🧜","merperson"],["🧝","elf"],["🧞","genie"],["🧟","zombie"]] },
  { name: "Hands", emojis: [["👋","wave"],["🤚","raised back of hand"],["🖐️","hand with fingers splayed"],["✋","raised hand"],["🖖","vulcan salute"],["🫰","hand with index finger and thumb crossed"],["🫱","rightwards hand"],["🫲","leftwards hand"],["🫳","palm down hand"],["🫴","palm up hand"],["🫏","donkey hands skip"],["👌","ok hand"],["🤌","pinched fingers"],["🤏","pinching hand"],["✌️","victory"],["🤞","crossed fingers"],["🫰","crossed fingers heart"],["🤟","love-you gesture"],["🤘","rock horns"],["🤙","call me hand"],["👈","backhand pointing left"],["👉","backhand pointing right"],["👆","backhand pointing up"],["🖕","middle finger"],["👇","backhand pointing down"],["☝️","index pointing up"],["🫵","index pointing at viewer"],["👍","thumb up"],["👎","thumb down"],["✊","raised fist"],["👊","oncoming fist"],["🫶","heart hands"],["👐","open hands"],["🙏","folded hands"]] },
  { name: "Hearts", emojis: [["❤️","red heart"],["🧡","orange heart"],["💛","yellow heart"],["💚","green heart"],["💙","blue heart"],["💜","purple heart"],["🖤","black heart"],["🤍","white heart"],["🤎","brown heart"],["💔","broken heart"],["❣️","heart exclamation"],["💕","two hearts"],["💞","revolving hearts"],["💓","beating heart"],["💗","growing heart"],["💖","sparkling heart"],["💘","heart with arrow"],["💝","heart with ribbon"],["💟","heart decoration"],["♥️","heart suit"],["💯","hundred points"],["🔥","fire"],["✨","sparkles"],["⭐","star"],["💥","collision"],["💫","dizzy star"],["❤️‍🔥","heart on fire"],["❤️‍🩹","mending heart"]] },
  { name: "Animals", emojis: [["🐶","dog face"],["🐱","cat face"],["🐭","mouse face"],["🐹","hamster face"],["🐰","rabbit face"],["🦊","fox face"],["🦝","raccoon"],["🐻","bear face"],["🐻‍❄️","polar bear"],["🐨","koala"],["🐼","panda"],["🐻‍❌","skip"],["🦥","sloth"],["🦦","otter"],["🦨","skunk"],["🦘","kangaroo"],["🦡","badger"],["🐾","paw prints"],["🦃","turkey"],["🐔","chicken"],["🐓","rooster"],["🐣","hatching chick"],["🐥","baby chick"],["🐤","front chick"],["🐦","bird"],["🐧","penguin"],["🕊️","dove"],["🦅","eagle"],["🦆","duck"],["🦢","swan"],["🦉","owl"],["🦤","dodo"],["🪶","feather"],["🦩","flamingo"],["🦚","peacock"],["🦜","parrot"],["🦢","swan alt"],["🪽","wing"],["🪿","goose"],["🐸","frog"],["🐊","crocodile"],["🐢","turtle"],["🦎","lizard"],["🐍","snake"],["🐲","dragon face"],["🐉","dragon"],["🦕","sauropod"],["🦖","T-rex"],["🦓","zebra"],["🦒","giraffe"],["🦣","mammoth"],["🦘","kangaroo alt"],["🐃","water buffalo"],["🐄","cow"],["🐂","ox"],["🐆","leopard"],["🐅","tiger"],["🐯","tiger face"],["🦁","lion"],["🐮","cow face"],["🐷","pig face"],["🐽","pig nose"],["🐖","pig"],["🐗","boar"],["🐵","monkey face"],["🐒","monkey"],["🐔","chicken alt"],["🐣","hatching alt"],["🐴","horse face"],["🦄","unicorn"],["🐝","bee"],["🪱","worm"],["🦋","butterfly"],["🐌","snail"],["🐞","ladybug"],["🐜","ant"],["🪰","fly"],["🪲","beetle"],["🪳","cockroach"],["🦟","mosquito"],["🦗","cricket"],["🕷️","spider"],["🦂","scorpion"],["🐙","octopus"],["🦑","squid"],["🦐","shrimp"],["🦞","lobster"],["🦀","crab"],["🐡","blowfish"],["🐠","tropical fish"],["🐟","fish"],["🐬","dolphin"],["🦈","shark"],["🐳","whale"],["🐋","whale alt"],["🐳","spouting whale"],["🐊","crocodile alt"],["🐅","tiger alt"],["🐆","leopard alt"],["🦓","zebra alt"],["🦍","gorilla"],["🦧","orangutan"],["🐘","elephant"],["🦣","mammoth alt"],["🦏","rhinoceros"],["🦛","hippopotamus"],["🐪","camel"],["🐫","two humps camel"],["🦙","llama"],["🦌","deer"],["🐩","poodle"],["🐕","dog"],["🦮","guide dog"],["🐕‍🦺","service dog"],["🐈","cat"],["🐈‍⬛","black cat"],["🐇","rabbit"],["🐿️","chipmunk"],["🦔","hedgehog"],["🦇","bat"],["🐻","bear"],["🐺","wolf"],["🐶","dog alt"]] },
  { name: "Nature", emojis: [["🌹","rose"],["🌻","sunflower"],["🌸","cherry blossom"],["🌺","hibiscus"],["🌷","tulip"],["🌼","blossom"],["🌱","seedling"],["🪴","potted plant"],["🌲","evergreen tree"],["🌳","deciduous tree"],["🌴","palm tree"],["🌵","cactus"],["🌾","sheaf of rice"],["🌿","herb"],["🍀","four leaf clover"],["🍁","maple leaf"],["🍂","fallen leaf"],["🍃","leaf fluttering"],["🪺","nest with eggs"],["🪹","empty nest"],["🍄","mushroom"],["🪸","coral"],["🌍","earth europe africa"],["🌎","earth americas"],["🌏","earth asia australia"],["🌐","globe meridians"],["☀️","sun"],["🌙","crescent moon"],["⭐","star alt"],["🌟","glowing star"],["💫","dizzy alt"],["⚡","lightning"],["☄️","comet"],["🔥","flame alt"],["🌈","rainbow"],["❄️","snowflake"],["☃️","snowman"],["⛄","snowman without snow"],["🌊","wave"],["💧","droplet"],["💦","sweat droplets"],["☔","umbrella rain"],["🌧️","rain cloud"],["🌩️","lightning cloud"],["🌦️","sun behind rain cloud"],["🌤️","sun behind small cloud"],["⛅","sun behind cloud"],["🌥️","cloud behind sun"],["☁️","cloud"],["🌫️","fog"],["🌬️","wind face"],["🌪️","tornado"],["🌋","volcano"],["🏔️","snow capped mountain"],["⛰️","mountain"],["🏖️","beach umbrella"],["🏝️","desert island"],["🏜️","desert"],["🌅","sunrise"],["🌆","city dusk"],["🌇","sunset"],["🌉","bridge night"],["♨️","hot springs"],["🗻","mount fuji"]] },
  { name: "Food", emojis: [["🍕","pizza"],["🍔","hamburger"],["🍟","french fries"],["🌭","hot dog"],["🍿","popcorn"],["🧂","salt"],["🥨","pretzel"],["🥯","bagel"],["🥞","pancakes"],["🧇","waffle"],["🧀","cheese"],["🍖","meat on bone"],["🍗","poultry leg"],["🥩","cut of meat"],["🍳","cooking egg"],["🍔","burger alt"],["🍕","pizza alt"],["🌮","taco"],["🌯","burrito"],["🥙","stuffed flatbread"],["🧆","falafel"],["🥚","egg"],["🍲","pot of food"],["🥘","shallow pan of food"],["🍛","curry rice"],["🍜","steaming bowl"],["🍝","spaghetti"],["🍠","roasted sweet potato"],["🍢","oden"],["🍣","sushi"],["🍱","bento box"],["🍘","rice cracker"],["🍙","rice ball"],["🍚","cooked rice"],["🍛","curry alt"],["🍥","fish cake swirl"],["🥠","fortune cookie"],["🥮","moon cake"],["🍡","dango"],["🍧","shaved ice"],["🍨","ice cream"],["🍦","soft ice cream"],["🥧","pie"],["🍰","shortcake"],["🎂","birthday cake"],["🍮","custard"],["🍭","lollipop"],["🍬","candy"],["🍫","chocolate bar"],["🍩","donut"],["🍪","cookie"],["🍯","honey pot"],["🍎","red apple"],["🍐","pear"],["🍊","tangerine"],["🍋","lemon"],["🍌","banana"],["🍉","watermelon"],["🍇","grapes"],["🍓","strawberry"],["🫐","blueberries"],["🍒","cherries"],["🍑","peach"],["🥭","mango"],["🍍","pineapple"],["🥥","coconut"],["🥝","kiwi"],["🍅","tomato"],["🍆","eggplant"],["🥑","avocado"],["🥦","broccoli"],["🥬","leafy green"],["🥒","cucumber"],["🌶️","hot pepper"],["🫑","bell pepper"],["🌽","ear of corn"],["🥕","carrot"],["🫒","olive"],["🧄","garlic"],["🧅","onion"],["🥔","potato"],["🍠","sweet potato alt"],["🫘","beans"],["🥜","peanuts"],["🌰","chestnut"],["🫚","ginger"],["🫛","pea pod"],["☕","coffee"],["🫖","teapot"],["🍵","teacup"],["🍶","sake"],["🍾","champagne bottle"],["🍷","wine glass"],["🍸","cocktail glass"],["🍹","tropical drink"],["🍺","beer mug"],["🍻","clinking beers"],["🥂","clinking glasses"],["🥃","tumbler glass"],["🫗","pouring liquid"],["🥤","cup with straw"],["🧋","bubble tea"],["🧃","beverage box"],["🧉","mate"],["🧊","ice"],["🥛","glass of milk"],["🍼","baby bottle"],["🫙","jar"]] },
  { name: "Activities", emojis: [["⚽","soccer ball"],["🏀","basketball"],["🏈","american football"],["⚾","baseball"],["🥎","softball"],["🎾","tennis"],["🏐","volleyball"],["🏉","rugby football"],["🥏","flying disc"],["🎱","pool billiards"],["🪀","yo-yo"],["🏓","ping pong"],["🏸","badminton"],["🏒","ice hockey"],["🏑","field hockey"],["🥍","lacrosse"],["🏏","cricket game"],["🥏","frisbee alt"],["🪃","boomerang"],["🥅","goal net"],["⛳","flag in hole"],["🪁","kite"],["🏹","bow and arrow"],["🎣","fishing pole"],["🤿","diving mask"],["🎽","running shirt"],["🎿","skis"],["🛷","sled"],["🥌","curling stone"],["🎯","direct hit target"],["🪂","parachute"],["🏆","trophy"],["🏅","sports medal"],["🥇","first place medal"],["🥈","second place medal"],["🥉","third place medal"],["🏵️","rosette"],["🎖️","military medal"],["🎗️","reminder ribbon"],["🎫","ticket"],["🎟️","admission tickets"],["🎪","circus tent"],["🤹","juggling"],["🤺","fencing"],["🤼","wrestlers"],["🤽","water polo"],["🤾","handball"],["🏇","horse racing"],["🧖","sauna"],["🏌️","golfer"],["🏄","surfer"],["🚣","rowboat person"],["🏊","swimmer"],["⛹️","person bouncing ball"],["🏋️","weight lifter"],["🚴","bicyclist"],["🚵","mountain bicyclist"],["🤸","cartwheeling"],["🤫","shushing alt"],["🤾","handball alt"],["🎮","video game"],["🕹️","joystick"],["🎲","game die"],["♟️","pawn"],["🎰","slot machine"],["🧩","puzzle piece"]] },
  { name: "Travel", emojis: [["🚗","automobile"],["🚕","taxi"],["🚙","sport utility vehicle"],["🚌","bus"],["🚎","trolleybus"],["🏎️","racing car"],["🚓","police car"],["🚑","ambulance"],["🚒","fire truck"],["🚐","minibus"],["🛻","pickup truck"],["🚚","delivery truck"],["🚛","articulated lorry"],["🚜","tractor"],["🏍️","motorcycle"],["🛵","motor scooter"],["🚲","bicycle"],["🛴","kick scooter"],["🛶","canoe"],["⛵","sailboat"],["🚤","speedboat"],["⛴️","ferry"],["🛳️","passenger ship"],["🚀","rocket"],["🛸","flying saucer"],["🚁","helicopter"],["✈️","airplane"],["🛩️","small airplane"],["🛫","airplane departure"],["🛬","airplane arrival"],["🪂","parachute alt"],["💺","seat"],["🚠","mountain cableway"],["🚡","aerial tramway"],["🛰️","satellite"],["🛎️","bellhop bell"],["🧳","luggage"],["⌛","hourglass done"],["⏳","hourglass not done"],["⌚","watch"],["⏰","alarm clock"],["⏱️","stopwatch"],["⏲️","timer clock"],["🕰️","mantelpiece clock"],["🕛","twelve oclock"],["🕐","one oclock"],["🕑","two oclock"],["🏠","house"],["🏡","house with garden"],["🏢","office building"],["🏣","japanese post office"],["🏤","post office"],["🏥","hospital"],["🏦","bank"],["🏨","hotel"],["🏪","convenience store"],["🏫","school"],["🏬","department store"],["🏭","factory"],["🏯","japanese castle"],["🏰","castle"],["💒","wedding chapel"],["🗼","tokyo tower"],["🗽","statue of liberty"],["⛩️","shinto shrine"],["🕌","mosque"],["🛕","hindu temple"],["🏖️","beach umbrella alt"],["🏝️","desert island alt"],["🏜️","desert alt"],["🗻","mount fuji alt"],["⛱️","umbrella ground"],["🎢","roller coaster"],["🎡","ferris wheel"],["🚂","locomotive"],["🚃","railway car"],["🚄","high speed train"],["🚅","bullet train"],["🚆","train"],["🚇","metro"],["🚈","light rail"],["🚊","tram"],["🚞","mountain railway"],["🚋","tram car"],["🚍","oncoming bus"],["🚎","oncoming trolleybus"],["🚐","oncoming bus alt"],["🚑","oncoming ambulance alt"],["🚒","oncoming fire engine alt"],["🚓","oncoming police car alt"],["🚔","police car alt"],["🚍","bus alt"]] },
  { name: "Objects", emojis: [["⌚","watch alt"],["📱","mobile phone"],["📲","mobile phone with arrow"],["💻","laptop"],["⌨️","keyboard"],["🖥️","desktop computer"],["🖨️","printer"],["🖱️","computer mouse"],["🖲️","trackball"],["🕹️","joystick alt"],["🗜️","clamp"],["💾","floppy disk"],["💿","optical disk"],["📀","dvd"],["🧮","abacus"],["📷","camera"],["📸","camera with flash"],["📹","video camera"],["🎥","movie camera"],["📽️","film projector"],["🎞️","film frames"],["📞","telephone receiver"],["☎️","telephone"],["📟","pager"],["📠","fax machine"],["📺","television"],["📻","radio"],["🎙️","studio microphone"],["🎚️","level slider"],["🎛️","control knobs"],["🧭","compass"],["⏱️","stopwatch alt"],["⏰","alarm clock alt"],["⏳","sandglass alt"],["📡","satellite antenna"],["🔋","battery"],["🔌","electric plug"],["🔦","flashlight"],["🕯️","candle"],["🪔","diya lamp"],["🧯","fire extinguisher"],["🛢️","oil drum"],["💸","money with wings"],["💵","dollar banknote"],["💴","yen banknote"],["💶","euro banknote"],["💷","pound banknote"],["🪙","coin"],["💰","money bag"],["💳","credit card"],["💎","gem stone"],["⚖️","balance scale"],["🪜","ladder"],["🦯","probing cane"],["🦮","guide dog"],["🧯","extinguisher alt"],["🔧","wrench"],["🔨","hammer"],["⚒️","hammer and pick"],["🛠️","hammer and wrench"],["⛏️","pick"],["🪓","axe"],["🪚","saw"],["🔩","nut and bolt"],["⚙️","gear"],["🪤","mouse trap"],["🧱","brick"],["🪨","rock"],["🪵","wood"],["🛎️","bellhop bell alt"],["🧳","luggage alt"],["📮","mailbox with prolonged flags"],["📪","closed mailbox with lowered flag"],["📫","closed mailbox with raised flag"],["📬","open mailbox with raised flag"],["📭","open mailbox with lowered flag"],["📦","package"],["🏷️","label"],["🛒","shopping cart"],["📫","mailbox alt"],["📥","inbox tray"],["📤","outbox tray"],["📨","incoming envelope"],["✉️","envelope"],["📧","e-mail envelope"],["💌","love letter"],["📩","envelope with arrow"],["📨","incoming alt"],["📫","mailbox flagged"],["📪","mailbox lowered"],["📬","mailbox open"],["📭","mailbox empty"],["📮","postbox"],["📯","postal horn"],["📜","scroll"],["📃","page with curl"],["📑","bookmark tabs"],["🔖","bookmark"],["🏷️","tag"],["💰","money bag alt"],["🧧","red envelope"],["🎀","ribbon"],["🎁","wrapped gift"],["🎈","balloon"],["🎏","carp streamer"],["🎊","confetti ball"],["🎉","party popper"],["🎂","birthday cake alt"],["🍰","shortcake alt"],["🍮","custard alt"],["🍭","lollipop alt"],["💣","bomb"],["🔮","crystal ball"],["🧿","evil eye amulet"],["🔮","crystal alt"],["🪬","hamsa"],["📿","prayer beads"],["💈","barber pole"],["⚗️","alembic"],["🔬","microscope"],["🔭","telescope"],["📡","satellite dish"],["💉","syringe"],["🩸","drop of blood"],["💊","pill"],["🩹","adhesive bandage"],["🩺","stethoscope"],["🩼","crutch"],["🛎️","service bell"],["🚪","door"],["🛗","elevator"],["🪟","window"],["🛏️","bed"],["🛋️","couch and lamp"],["🪑","chair"],["🚽","toilet"],["🪠","plunger"],["🚿","shower"],["🛁","bathtub"],["🪤","trap alt"],["🪒","razor"],["🧴","lotion bottle"],["🧷","safety pin"],["🧹","broom"],["🧺","basket"],["🧻","roll toilet paper"],["🪣","bucket"],["🧼","soap"],["🫧","bubbles"],["🪥","toothbrush"]] },
  { name: "Symbols", emojis: [["❤️","heart alt"],["💔","broken heart alt"],["💯","hundred alt"],["💢","anger symbol"],["💥","collision alt"],["💫","dizzy alt"],["💦","sweat droplets alt"],["💨","dashing away"],["🕳️","hole"],["💬","speech balloon"],["👁️‍🗨️","eye speech bubble"],["🗨️","left speech bubble"],["🗯️","right anger bubble"],["💭","thought balloon"],["💤","zzz sleep"],["👋","wave alt"],["♨️","hot springs"],["♻️","recycling symbol"],["⚜️","fleur-de-lis"],["🔱","trident emblem"],["📛","name badge"],["🔰","japanese beginner symbol"],["⭕","red circle"],["✅","check mark button"],["☑️","ballot box check"],["✔️","check mark"],["❌","cross mark"],["❎","cross mark button"],["➕","plus"],["➖","minus"],["➗","divide"],["➰","curly loop"],["➿","double curly loop"],["〽️","part alternation mark"],["✳️","eight spoked asterisk"],["✴️","eight pointed star"],["❄️","snowflake alt"],["❇️","sparkle"],["©️","copyright"],["®️","registered"],["™️","trade mark"],["🔟","keycap 10"],["🔢","input numbers"],["🔣","input symbols"],["🔤","input latin letters"],["🅰️","a button"],["🆎","ab button"],["🅱️","b button"],["🆑","cl button"],["🆘","sos button"],["🆔","id button"],["♿","wheelchair symbol"],["🚹","mens room"],["🚺","womens room"],["🚻","restroom"],["🚮","litter in bin symbol"],["🚰","potable water"],["♻️","recycle alt"],["⚠️","warning"],["🚸","children crossing"],["🔱","trident alt"],["⚛️","atom symbol"],["🈳","japanese vacant button"],["🈐","concealed"],["🈑","japanese reserved button"],["🈒","japanese bargain button"],["🈓","japanese discount button"],["🈔","japanese free of charge button"],["🈕","japanese prohibited button"],["🈖","japanese acceptable button"],["🈗","japanese application fee button"],["🈘","japanese passing grade button"],["🈙","japanese congratulations button"],["🈚","japanese secret button"],["🈛","japanese congratulations alt"],["🈜","japanese secret alt"],["🈝","japanese coral button"],["🈞","free button"],["🈟","cool button"],["🈠","new button"],["🈡","ng button"],["🈢","ok button"],["🈣","parking meter alt"],["🈤","a button katakana"],["🈥","sa button"],["🈦","u5 button"],["🈧","u7 button"],["🈨","min button"],["🈩","u55 button"],["🈪","u6 button"],["🈫","u8 button"],["🈬","u9 button"],["🈭","u10 button"],["🈮","u11 button"],["🈯","u12 button"],["🈰","u13 button"],["🈱","u14 button"],["🈲","prohibited alt"],["✅","green check alt"],["♥️","heart suit alt"],["♦️","diamond suit"],["♣️","club suit"],["♠️","spade suit"],["🃏","joker"],["🀄","mahjong red dragon"],["🎴","flower playing cards"],["🔴","red circle alt"],["🟠","orange circle"],["🟡","yellow circle"],["🟢","green circle"],["🔵","blue circle"],["🟣","purple circle"],["🟤","brown circle"],["⚫","black circle"],["⚪","white circle"],["🟥","red square"],["🟧","orange square"],["🟨","yellow square"],["🟩","green square"],["🟦","blue square"],["🟪","purple square"],["🟫","brown square"],["⬛","black large square"],["⬜","white large square"],["◼️","black medium square"],["◻️","white medium square"],["▪️","black small square"],["▫️","white small square"],["🔶","large orange diamond"],["🔷","large blue diamond"],["🔸","small orange diamond"],["🔹","small blue diamond"],["🔺","red triangle up"],["🔻","red triangle down"],["💠","flower diamond"],["🔘","radio button"],["🔳","white square button"],["🔲","black square button"]] },
  { name: "Vibes", emojis: [["💀","skull face"],["☠️","skull and crossbones"],["👻","ghost"],["🎃","jack-o-lantern"],["👹","ogre"],["👺","goblin"],["🤡","clown"],["👽","alien"],["🛸","flying saucer"],["🖤","black heart"],["🥀","wilted flower"],["⚰️","coffin"],["🪦","headstone"],["🕸️","spider web"],["🕷️","spider"],["🦇","bat"],["🐺","wolf"],["🌑","new moon"],["🌚","new moon face"],["⚡","lightning bolt"],["🌩️","cloud with lightning"],["🔥","fire"],["🗡️","dagger"],["⚔️","crossed swords"],["🛡️","shield"],["🔪","kitchen knife"],["🧨","firecracker"],["💥","explosion"],["💣","bomb"],["🩸","blood drop"],["🔮","crystal ball"],["🧿","evil eye"],["🃏","joker card"],["♠️","spade suit"],["♥️","heart suit alt"],["♦️","diamond suit alt"],["♣️","club suit alt"],["🌀","cyclone"],["👁️","eye"],["🫣","peeking face"],["🥷","ninja"],["🦹","supervillain"],["🧛","vampire"],["🧟","zombie"],["🧞","genie"],["🧙","mage"],["🎭","performing arts masks"],["🕶️","sunglasses dark"],["🌙","crescent moon alt"],["🌌","milky way"],["☄️","comet"]] },
];
const MD_CACHE = new Map<string, ReactNode[]>();
const MAX_FILE = 512 * 1024;

export default function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [reactionBusy, setReactionBusy] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const [step, setStep] = useState(0);
  const [phrase, setPhrase] = useState("");
  const [savedPhrase, setSavedPhrase] = useState(false);
  const [unlockPhrase, setUnlockPhrase] = useState("");
  const [lockPinInput, setLockPinInput] = useState("");
  const [pinNew, setPinNew] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinCurrent, setPinCurrent] = useState("");
  const [resetArmed, setResetArmed] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [settingsSearch, setSettingsSearch] = useState("");
  const [theme, setTheme] = useState<"dark" | "light" | "amoled" | "system">(() => { try { const v = localStorage.getItem("roat_theme"); return v === "light" || v === "amoled" || v === "system" ? v : "dark"; } catch { return "dark"; } });
  const [systemDark, setSystemDark] = useState(() => { try { return window.matchMedia("(prefers-color-scheme: dark)").matches; } catch { return true; } });
  useEffect(() => { const mq = window.matchMedia("(prefers-color-scheme: dark)"); const fn = (e: MediaQueryListEvent) => setSystemDark(e.matches); mq.addEventListener("change", fn); return () => mq.removeEventListener("change", fn); }, []);
  const resolvedTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;
  const [wallpaperPattern, setWallpaperPattern] = useState<"dots" | "grid" | "gradient" | "matrix" | "none">(() => { try { const p = localStorage.getItem("roat_wallpaper_pattern"); if (p === "dots" || p === "grid" || p === "gradient" || p === "matrix" || p === "none") return p; return localStorage.getItem("roat_wallpaper") === "0" ? "none" : "dots"; } catch { return "dots"; } });
  const [chatBg, setChatBg] = useState(() => { try { return localStorage.getItem("roat_chat_bg") || ""; } catch { return ""; } });
  const [accentPresetId, setAccentPresetId] = useState(() => { try { return localStorage.getItem("roat_accent_preset") || "mono"; } catch { return "mono"; } });
  const [accentCustom, setAccentCustom] = useState(() => { try { return localStorage.getItem("roat_accent_custom") || ""; } catch { return ""; } });
  const [setupStage, setSetupStage] = useState(0);
  const [showSetupReplay, setShowSetupReplay] = useState(false);
  const [setupReplayStage, setSetupReplayStage] = useState(0);
  const [wizardNode, setWizardNode] = useState(() => { try { return localStorage.getItem("roat_setup_node") || ""; } catch { return ""; } });
  const [wizardHubAddr, setWizardHubAddr] = useState("");
  const [wizardHubFp, setWizardHubFp] = useState("");
  const [densityCompact, setDensityCompact] = useState(() => { try { return localStorage.getItem("roat_density") === "compact"; } catch { return false; } });
  const [fontSize, setFontSize] = useState(() => { try { return localStorage.getItem("roat_fontsize") || "16px"; } catch { return "16px"; } });
  const [showStatus, setShowStatus] = useState(() => { try { return localStorage.getItem("roat_show_status") !== "0"; } catch { return true; } });
  const [chatLayout, setChatLayout] = useState<"normal" | "oneway">(() => { try { return localStorage.getItem("roat_chat_layout") === "oneway" ? "oneway" : "normal"; } catch { return "normal"; } });
  const [bubbleShape, setBubbleShape] = useState<"rounded" | "sharp" | "pill">(() => { try { const v = localStorage.getItem("roat_bubble_shape"); return v === "sharp" || v === "pill" ? v : "rounded"; } catch { return "rounded"; } });
  const [chatWidth, setChatWidth] = useState<"narrow" | "default" | "wide">(() => { try { const v = localStorage.getItem("roat_chat_width"); return v === "narrow" || v === "wide" ? v : "default"; } catch { return "default"; } });
  const [notifEnabled, setNotifEnabled] = useState(() => { try { return localStorage.getItem("roat_notif") !== "0"; } catch { return true; } });
  const [notifPreview, setNotifPreview] = useState(() => { try { return localStorage.getItem("roat_notif_preview") !== "0"; } catch { return true; } });
  const [autoUpdate, setAutoUpdate] = useState(() => { try { return localStorage.getItem("roat_auto_update") !== "0"; } catch { return true; } });
  const [importText, setImportText] = useState("");
  const [importName, setImportName] = useState("");
  const [importArmed, setImportArmed] = useState(false);
  const [restorePhrase, setRestorePhrase] = useState("");
  const [wizardRestore, setWizardRestore] = useState(false);
  const [displayName, setDisplayName] = useState("");

  const [selected, setSelected] = useState("");
  const [composer, setComposer] = useState("");
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [cardText, setCardText] = useState("");
  const [addCard, setAddCard] = useState("");
  const [addName, setAddName] = useState("");
  const [nodeAddrInput, setNodeAddrInput] = useState("");
  const [hubAddrInput, setHubAddrInput] = useState("");
  const [hubFpInput, setHubFpInput] = useState("");
  const [inviteText, setInviteText] = useState("");
  const [invitePreview, setInvitePreview] = useState<InvitePreview | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [showInfoPane, setShowInfoPane] = useState(false);
  const [showTopMenu, setShowTopMenu] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<CtxMenu>(null);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      const v = parseInt(localStorage.getItem("roat_sidebar_width") || "340", 10);
      return Number.isFinite(v) ? Math.min(520, Math.max(72, v)) : 340;
    } catch { return 340; }
  });
  const sidebarWidthRef = useRef(sidebarWidth);

  const [replyMsg, setReplyMsg] = useState<Msg | null>(null);
  const [editMsg, setEditMsg] = useState<Msg | null>(null);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [lightbox, setLightbox] = useState<{ src: string; name: string; size: number; conv: string; msgId: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [emojiQuery, setEmojiQuery] = useState("");
  const [emojiCat, setEmojiCat] = useState("Smileys");
  const [skinTone, setSkinTone] = useState(() => { try { return localStorage.getItem("roat_skin_tone") || ""; } catch { return ""; } });
  const [previewEmoji, setPreviewEmoji] = useState<{ em: string; nm: string } | null>(null);
  const [recents, setRecents] = useState<[string, string][]>(() => { try { const v = JSON.parse(localStorage.getItem("roat_recent_emoji") || "[]"); return Array.isArray(v) ? (v as unknown[]).filter((x): x is [string, string] => Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && typeof x[1] === "string").slice(0, 28) : []; } catch { return []; } });
  function addRecent(em: string, nm: string) {
    setRecents((prev) => {
      const next: [string, string][] = [[em, nm] as [string, string], ...prev.filter(([e]) => e !== em)].slice(0, 28);
      try { localStorage.setItem("roat_recent_emoji", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }
  const [gifEnabled, setGifEnabled] = useState(() => { try { return localStorage.getItem("roat_gif_enabled") !== "0"; } catch { return true; } });
  const [gifProvider, setGifProvider] = useState<"giphy" | "klippy">(() => { try { const v = localStorage.getItem("roat_gif_provider"); return v === "klippy" || v === "tenor" ? "klippy" : "giphy"; } catch { return "giphy"; } });
  const [gifApiKey, setGifApiKey] = useState("");
  const gifKeyReadyRef = useRef(false);
  const [showGif, setShowGif] = useState(false);
  const [gifQuery, setGifQuery] = useState("");
  const [gifResults, setGifResults] = useState<GifItem[]>([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState("");
  const [gifTesting, setGifTesting] = useState(false);
  const [gifTestMsg, setGifTestMsg] = useState("");
  const [favGifs, setFavGifs] = useState<GifItem[]>(() => { try { const v = JSON.parse(localStorage.getItem("roat_fav_gifs") || "[]"); return Array.isArray(v) ? (v as unknown[]).filter((x): x is GifItem => !!x && typeof x === "object" && typeof (x as GifItem).full === "string" && !!(x as GifItem).full) : []; } catch { return []; } });
  const [favGifUrl, setFavGifUrl] = useState("");
  const gifReqRef = useRef(0);
  const [unreadAnchor, setUnreadAnchor] = useState<string | null>(null);
  const [chatSearchIdx, setChatSearchIdx] = useState(0);
  const [shortcodeToken, setShortcodeToken] = useState<string | null>(null);
  const [shortcodeIdx, setShortcodeIdx] = useState(0);
  const [hidePreviews, setHidePreviews] = useState(() => { try { return localStorage.getItem("roat_hide_previews") === "1"; } catch { return false; } });
  const [infoRack, setInfoRack] = useState("");
  const [showRackInfo, setShowRackInfo] = useState(false);
  const [expandedRacks, setExpandedRacks] = useState<Record<string, boolean>>({});
  const [rackNameDraft, setRackNameDraft] = useState("");
  const [rackGroupSel, setRackGroupSel] = useState<string[]>([]);
  const [rackMemberSel, setRackMemberSel] = useState<string[]>([]);
  const [rackRemoveArm, setRackRemoveArm] = useState<string | null>(null);
  const [rackMemberRemoveArm, setRackMemberRemoveArm] = useState<string | null>(null);
  const [rackLeaveArmed, setRackLeaveArmed] = useState(false);
  const [rackDescDraft, setRackDescDraft] = useState("");
  const [rackPicDraft, setRackPicDraft] = useState("");
  const [rackCardText, setRackCardText] = useState("");
  const [rackDeleteArmed, setRackDeleteArmed] = useState(false);
  const [nodeRemoveArm, setNodeRemoveArm] = useState<string | null>(null);
  const [deleteArmId, setDeleteArmId] = useState<string | null>(null);
  const [showStarred, setShowStarred] = useState(false);
  const rackPicInputRef = useRef<HTMLInputElement>(null);
  const [rackName, setRackName] = useState("");
  const [rackMembers, setRackMembers] = useState<string[]>([]);
  const [rackGroupsSel, setRackGroupsSel] = useState<string[]>([]);
  const [groupForRack, setGroupForRack] = useState<string | null>(null);
  const [convertArmed, setConvertArmed] = useState(false);
  const [fontId, setFontId] = useState(() => { try { return localStorage.getItem("roat_font") || "manrope"; } catch { return "manrope"; } });
  const [bgImage, setBgImage] = useState(() => { try { return localStorage.getItem("roat_bg_image") || ""; } catch { return ""; } });
  const [seenByFor, setSeenByFor] = useState<string | null>(null);
  const [reactTarget, setReactTarget] = useState<{ conv: string; id: string } | null>(null);
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [switcherQuery, setSwitcherQuery] = useState("");
  const [switcherIdx, setSwitcherIdx] = useState(0);
  const [chatFilter, setChatFilter] = useState<"all" | "unread" | "groups">("all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftsRef = useRef<Record<string, string>>({});
  const draftsLoadedRef = useRef(false);
  const draftsSaveTimer = useRef<number | undefined>(undefined);
  const [pinnedMsgs, setPinnedMsgs] = useState<Record<string, string>>(() => { try { const v = JSON.parse(localStorage.getItem("roat_pinned_msg") || "{}"); return v && typeof v === "object" ? (v as Record<string, string>) : {}; } catch { return {}; } });
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [echoes, setEchoes] = useState<{ conv: string; msg: Msg }[]>([]);
  const [echoEdits, setEchoEdits] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [appearanceCode, setAppearanceCode] = useState("");
  const [notifSound, setNotifSound] = useState(() => { try { return localStorage.getItem("roat_notif_sound") === "1"; } catch { return false; } });
  const [stickBottom, setStickBottom] = useState(true);
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [lowEnd, setLowEnd] = useState(() => { try { const v = localStorage.getItem("roat_low_end"); if (v !== null) return v === "1"; const cores = navigator.hardwareConcurrency || 4; const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory; return cores <= 2 || (typeof mem === "number" && mem <= 2); } catch { return false; } });
  const recRef = useRef<{ recorder: MediaRecorder; stream: MediaStream; chunks: Blob[]; startedAt: number } | null>(null);
  const restoredConvRef = useRef(false);
  const quickJumpRef = useRef<(n: number) => void>(() => undefined);
  function scheduleDraftsSave(next: Record<string, string>) {
    window.clearTimeout(draftsSaveTimer.current);
    draftsSaveTimer.current = window.setTimeout(() => { void call("set_drafts", { drafts: next }).catch(() => undefined); }, 600);
  }
  function flushDrafts() {
    window.clearTimeout(draftsSaveTimer.current);
    const next = { ...draftsRef.current };
    const conv = selectedRef.current;
    if (conv) {
      if (composerTextRef.current) next[conv] = composerTextRef.current; else delete next[conv];
    }
    draftsRef.current = next;
    void call("set_drafts", { drafts: next }).catch(() => undefined);
  }
  function writeDraft(conv: string, text: string) {
    const prev = draftsRef.current;
    if ((prev[conv] ?? "") === text) return;
    const next = { ...prev };
    if (text) next[conv] = text; else delete next[conv];
    draftsRef.current = next;
    setDrafts(next);
    scheduleDraftsSave(next);
  }
  function setPinnedMsgFor(conv: string, id: string) {
    setPinnedMsgs((prev) => {
      const next = { ...prev };
      if (id) next[conv] = id; else delete next[conv];
      try { localStorage.setItem("roat_pinned_msg", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }
  const [reactFor, setReactFor] = useState<string | null>(null);
  const [forwardSrc, setForwardSrc] = useState<{ conv: string; id: string } | null>(null);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [chatQuery, setChatQuery] = useState("");
  const [infoConv, setInfoConv] = useState("");
  const [renameDraft, setRenameDraft] = useState("");
  const [leaveArmed, setLeaveArmed] = useState(false);
  const [profileUser, setProfileUser] = useState<string | null>(null);
  const [showRequests, setShowRequests] = useState(false);
  const [mentionToken, setMentionToken] = useState<string | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [addMembersSel, setAddMembersSel] = useState<string[]>([]);
  const [removeFor, setRemoveFor] = useState<string | null>(null);
  const [groupCardText, setGroupCardText] = useState("");
  const [appVersion, setAppVersion] = useState("");
  const [updInfo, setUpdInfo] = useState<{ tag: string; url: string } | null>(null);
  const [updChecking, setUpdChecking] = useState(false);
  const [updCurrent, setUpdCurrent] = useState(false);
  const [updError, setUpdError] = useState("");
  const [updBusy, setUpdBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const profilePicInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const lastTypingRef = useRef(0);
  const msgScrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const prevConvRef = useRef("");
  const prevLastRef = useRef("");
  const prevTypingRef = useRef(false);
  const readAttemptRef = useRef("");
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  draftsRef.current = drafts;
  const composerTextRef = useRef(composer);
  composerTextRef.current = composer;
  const notifEnabledRef = useRef(notifEnabled);
  notifEnabledRef.current = notifEnabled;
  const notifPreviewRef = useRef(notifPreview);
  notifPreviewRef.current = notifPreview;
  const notifSoundRef = useRef(notifSound);
  notifSoundRef.current = notifSound;
  const focusedRef = useRef(true);
  const seenMsgIdsRef = useRef<Map<string, Set<string>>>(new Map());
  const seededRef = useRef(false);
  const prevReqCountRef = useRef(0);
  const prevUnacceptedRacksRef = useRef(0);
  const autoCheckedRef = useRef(false);
  const mentionCandidatesRef = useRef<{ userid: string; name: string }[]>([]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  const copyText = useCallback(async (text: string, successMsg = "Copied"): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
      return true;
    } catch {
      showToast("Could not copy to clipboard");
      return false;
    }
  }, [showToast]);

  const normPhrase = (s: string) => s.trim().split(/\s+/).filter(Boolean).join(" ");

  // Plain-text diagnostics for bug reports (no phrase/keys/history/pics).
  function diagnosticsText(): string {
    return [
      `roat ${appVersion || "?"}`,
      `userid: ${snap?.userid ?? "?"}`,
      `outbox queued: ${snap?.outbox_len ?? 0}`,
      `contacts: ${snap?.contacts?.length ?? 0} groups: ${snap?.groups?.length ?? 0} servers: ${snap?.racks?.length ?? 0}`,
      `nodes: ${(snap?.nodes ?? []).join(", ") || "(none)"}`,
      ...(snap?.node_status ?? []).map((n) => `  ${n.addr}: ${n.state}${n.error ? ` (${n.error})` : ""}`),
      `hubs: ${(snap?.hubs ?? []).join(", ") || "(none)"}`,
      `discovered: ${snap?.discovered?.length ?? 0}`,
    ].join("\n");
  }

  // Pull a roat contact card out of prose/quotes/backticks (or a pasted raw
  // JSON card). The backend still strictly decodes + verifies keys, so
  // frontend cleaning can never weaken validation.
  function extractCard(text: string): string {
    const cleaned = text.replace(/["'`]/g, " ").replace(/\s+/g, " ").trim();
    const tokens = cleaned.match(/[A-Za-z0-9_-]{200,}/g) ?? [];
    if (tokens.length) { const best = tokens.sort((a, b) => b.length - a.length)[0]; if (best) return best; }
    const b0 = cleaned.indexOf("{");
    const b1 = cleaned.lastIndexOf("}");
    if (b0 >= 0 && b1 > b0) {
      try {
        const obj = JSON.parse(cleaned.slice(b0, b1 + 1)) as Record<string, unknown>;
        if (obj && typeof obj.userid === "string" && obj.recipient_public && obj.signer_public) {
          const bytes = new TextEncoder().encode(JSON.stringify(obj));
          let bin = "";
          for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
          return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        }
      } catch { /* not a JSON card */ }
    }
    return text.trim();
  }

  function pasteCardHandler(set: (v: string) => void) {
    return (e: { clipboardData: DataTransfer; preventDefault: () => void }) => {
      const t = e.clipboardData.getData("text");
      const ex = extractCard(t);
      if (ex && ex !== t.trim()) { e.preventDefault(); set(ex); showToast("Contact card detected"); }
    };
  }

  const fireNotify = useCallback(async (title: string, body: string) => {
    try {
      const { isPermissionGranted, requestPermission, sendNotification } = await import("@tauri-apps/plugin-notification");
      let granted = await isPermissionGranted().catch(() => false);
      if (!granted) {
        granted = (await requestPermission().catch(() => "denied" as const)) === "granted";
      }
      if (granted) sendNotification({ title, body });
    } catch { /* desktop notifications unavailable in this environment */ }
  }, []);

  function playPop() {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(620, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.13);
    } catch { /* audio unavailable */ }
  }

  async function performUpdate() {
    if (updBusy) return;
    setUpdBusy(true);
    setUpdError("");
    try {
      // Backend downloads the platform build, installs/replaces it and
      // restarts the app — this call normally never returns successfully.
      await call("update_now");
      setUpdBusy(false);
    } catch (e) {
      setUpdBusy(false);
      setUpdError(`Update failed: ${String(e)}`);
      showToast("Update failed — see Settings > Updates");
    }
  }

  const runUpdateCheck = useCallback(async (manual: boolean) => {
    // Throttle automatic checks: the unauthenticated GitHub API allows
    // 60 requests/hour/IP, and a check on every launch burns that budget
    // (failures then look like "no update"). Manual checks always run.
    if (!manual) {
      try {
        const last = Number(localStorage.getItem("roat_last_update_check") || 0);
        if (last && Date.now() - last < 12 * 3600 * 1000) return;
      } catch { /* storage unavailable: check anyway */ }
    }
    setUpdChecking(true);
    setUpdError("");
    try {
      const r = await call<{ tag: string; url: string; current?: string }>("check_updates");
      try { localStorage.setItem("roat_last_update_check", String(Date.now())); } catch { /* ignore */ }
      const latest = r.tag.replace(/^v/, "");
      const current = (r.current || appVersion || "0.1.0").replace(/^v/, "");
      if (isNewerVersion(latest, current)) {
        setUpdInfo({ tag: r.tag, url: r.url });
        setUpdCurrent(false);
        if (!manual && autoUpdate) {
          showToast(`Updating roat to ${r.tag}…`);
          void performUpdate();
        } else {
          showToast(manual ? `Update available: ${r.tag}` : `Update available: ${r.tag} — see Settings > Updates`);
        }
      } else {
        setUpdInfo(null);
        setUpdCurrent(true);
        if (manual) showToast("You're on the latest version");
      }
    } catch (e) {
      if (manual) setUpdError(`Could not check for updates: ${String(e)}`);
    } finally {
      setUpdChecking(false);
    }
  }, [appVersion, showToast, autoUpdate]);

  const refreshRef = useRef<() => Promise<void>>(async () => undefined);
  const refresh = useCallback(async () => {
    try {
      const s = await call<Snapshot>("get_snapshot");
      // A successful snapshot means we are unlocked, even on older backends
      // whose snapshot payload omits the flag.
      setSnap({ ...s, unlocked: s.unlocked ?? true, has_saved: s.has_saved ?? true });
      if (s.drafts && !draftsLoadedRef.current) { draftsLoadedRef.current = true; setDrafts(s.drafts); }
      setError("");
    } catch (e) {
      if (String(e) === "core_busy") {
        // Boot/poll window: the backend poll loop briefly holds the core
        // while syncing in the background. Keep the current snapshot (or
        // the loading skeleton on first paint) and retry shortly instead
        // of flashing the lock screen.
        window.setTimeout(() => { void refreshRef.current(); }, 700);
        return;
      }
      try {
        const st = await call<Snapshot>("get_status");
        setSnap(st);
      } catch { setError(String(e)); }
    }
  }, []);
  refreshRef.current = refresh;

  useEffect(() => {
    // Persistent login: if this device has a saved session, unlock silently.
    void (async () => {
      try {
        const st = await call<Snapshot>("get_status");
        if (!st.unlocked && st.auto_available) {
          try { await call("unlock_auto"); } catch { /* fall back to phrase unlock */ }
        }
      } catch { /* ignore */ }
      void refresh();
    })();
    void call<string | null>("get_gif_api_key").then((v) => { if (v) setGifApiKey(v); }).catch(() => undefined).finally(() => { gifKeyReadyRef.current = true; });
    void call<Record<string, string>>("get_drafts").then((v) => { if (v && typeof v === "object" && !draftsLoadedRef.current) { draftsLoadedRef.current = true; setDrafts(v); } }).catch(() => undefined);
    let unlisten: (() => void) | undefined;
    listen("state-changed", () => { void refresh(); }).then((fn) => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, [refresh]);

  useEffect(() => {
    if (modal === "settings" && snap) {
      setNameDraft(snap.display_name ?? "");
    }
    if (modal === "info") {
      const g = snap?.groups?.find((x) => `group:${x.group_id}` === infoConv);
      setRenameDraft(g?.name ?? "");
      setLeaveArmed(false);
      setConvertArmed(false);
      setAddMembersSel([]);
      setRemoveFor(null);
      setGroupCardText("");
    }
  }, [modal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Client-side auto-lock: lock the UI after inactivity (Settings).
  useEffect(() => {
    if (!snap?.unlocked || snap.ui_locked || !snap.lock_enabled || !snap.lock_timeout_sec) return;
    const timeoutSec = snap.lock_timeout_sec;
    let timer: number | undefined;
    let lastReset = 0;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void call("lock_ui").catch(() => undefined).then(() => void refresh());
      }, timeoutSec * 1000);
    };
    const activity = () => {
      const now = Date.now();
      if (now - lastReset < 2000) return;
      lastReset = now;
      arm();
    };
    arm();
    window.addEventListener("mousemove", activity);
    window.addEventListener("keydown", activity);
    window.addEventListener("click", activity);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousemove", activity);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("click", activity);
    };
  }, [snap?.unlocked, snap?.ui_locked, snap?.lock_enabled, snap?.lock_timeout_sec, refresh]);

  // Appearance preferences (persisted locally in the webview).
  useEffect(() => {
    try {
      localStorage.setItem("roat_wallpaper_pattern", wallpaperPattern);
      localStorage.setItem("roat_wallpaper", wallpaperPattern === "none" ? "0" : "1");
      localStorage.setItem("roat_chat_bg", chatBg);
      localStorage.setItem("roat_density", densityCompact ? "compact" : "comfortable");
      localStorage.setItem("roat_fontsize", fontSize);
      localStorage.setItem("roat_show_status", showStatus ? "1" : "0");
      localStorage.setItem("roat_chat_layout", chatLayout);
      localStorage.setItem("roat_notif", notifEnabled ? "1" : "0");
      localStorage.setItem("roat_notif_preview", notifPreview ? "1" : "0");
      localStorage.setItem("roat_auto_update", autoUpdate ? "1" : "0");
      localStorage.setItem("roat_gif_enabled", gifEnabled ? "1" : "0");
      localStorage.setItem("roat_gif_provider", gifProvider);
      localStorage.setItem("roat_notif_sound", notifSound ? "1" : "0");
      localStorage.setItem("roat_hide_previews", hidePreviews ? "1" : "0");
      localStorage.setItem("roat_theme", theme);
      localStorage.setItem("roat_bubble_shape", bubbleShape);
      localStorage.setItem("roat_chat_width", chatWidth);
      document.documentElement.style.fontSize = fontSize;
    } catch { /* storage unavailable */ }
  }, [wallpaperPattern, chatBg, densityCompact, fontSize, showStatus, theme, chatLayout, notifEnabled, notifPreview, autoUpdate, gifEnabled, gifProvider, notifSound, hidePreviews, bubbleShape, chatWidth]);

  // Persist GIF API key via backend command (debounced, memory fallback).
  useEffect(() => {
    if (!gifKeyReadyRef.current) return;
    const t = window.setTimeout(() => { void call("set_gif_api_key", { key: gifApiKey }).catch(() => undefined); }, 600);
    return () => window.clearTimeout(t);
  }, [gifApiKey]);

  // Flush drafts when the window loses focus / hides.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "hidden") flushDrafts(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", flushDrafts);
    return () => { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("blur", flushDrafts); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Accent theming: publish CSS variables for the whole app.
  useEffect(() => {
    const preset = ACCENT_PRESETS.find((p) => p.id === accentPresetId) ?? ACCENT_PRESETS[0];
    let accent = preset.accent;
    let ink = preset.ink;
    let own = preset.own;
    let ownLight = preset.ownLight;
    if (accentCustom) {
      accent = accentCustom;
      ink = inkFor(accentCustom);
      own = hexMix(accentCustom, "#000000", 0.4);
      ownLight = hexMix(accentCustom, "#ffffff", 0.84);
    }
    const root = document.documentElement;
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--accent-ink", ink);
    root.style.setProperty("--own-bubble", own);
    root.style.setProperty("--own-bubble-light", ownLight);
    try {
      localStorage.setItem("roat_accent_preset", accentPresetId);
      localStorage.setItem("roat_accent_custom", accentCustom);
    } catch { /* ignore */ }
  }, [accentPresetId, accentCustom]);

  // Font family (Appearance): publish --font-sans + persist.
  useEffect(() => {
    const opt = FONT_OPTIONS.find((f) => f.id === fontId) ?? FONT_OPTIONS[0];
    document.documentElement.style.setProperty("--font-sans", opt.stack);
    try { localStorage.setItem("roat_font", fontId); } catch { /* ignore */ }
  }, [fontId]);

  // Low-end mode flag for MatrixRain (checked via window) + persistence.
  useEffect(() => {
    (window as unknown as { __roatLowEnd?: boolean }).__roatLowEnd = lowEnd;
    try { localStorage.setItem("roat_low_end", lowEnd ? "1" : "0"); } catch { /* ignore */ }
  }, [lowEnd]);

  useEffect(() => {
    if (!ctxMenu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setCtxMenu(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ctxMenu]);

  // Esc closes any modal, even from a field (except while composing IME).
  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.isComposing) return;
      setModal(null);
      setGroupForRack(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal]);

  // Esc closes the info/server modal overlays too.
  useEffect(() => {
    if (!showInfoPane && !showRackInfo) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.isComposing) { setShowInfoPane(false); setShowRackInfo(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showInfoPane, showRackInfo]);

  // Ctrl+K quick switcher.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        quickJumpRef.current(Number(e.key) - 1);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSwitcherQuery("");
        setSwitcherIdx(0);
        setShowSwitcher((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Esc closes the image lightbox and the sidebar top menu too.
  useEffect(() => {
    if (!lightbox && !showTopMenu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.isComposing) { setLightbox(null); setShowTopMenu(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, showTopMenu]);

  // Keep Tab inside an open overlay dialog (they declare aria-modal, so
  // focus must not wander into the background UI behind them).
  useEffect(() => {
    if (!modal && !lightbox && !showSwitcher) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const dialogs = document.querySelectorAll('[role="dialog"]');
      const dialog = dialogs[dialogs.length - 1];
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')
      ).filter((el) => el.getClientRects().length > 0);
      if (focusables.length === 0) { e.preventDefault(); return; }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !dialog.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !dialog.contains(active))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal, lightbox, showSwitcher]);

  // Reopen the last-opened chat on launch.
  useEffect(() => {
    if (restoredConvRef.current || !snap?.unlocked || !snap.contacts) return;
    restoredConvRef.current = true;
    try {
      const last = localStorage.getItem("roat_last_conv") || "";
      if (last && ((snap.contacts ?? []).some((c) => c.userid === last) || (snap.groups ?? []).some((g) => `group:${g.group_id}` === last))) {
        void openConv(last);
      }
    } catch { /* ignore */ }
  }, [snap?.unlocked]); // eslint-disable-line react-hooks/exhaustive-deps

  // Unread count in the window title.
  useEffect(() => {
    const total = Object.values(snap?.history ?? {}).reduce((n, msgs) => n + msgs.filter((m) => m.dir === "in" && !m.read).length, 0);
    document.title = total > 0 ? `(${total}) roat` : "roat";
  }, [snap]);

  useEffect(() => {
    if (editMsg) composerRef.current?.focus();
  }, [editMsg, replyMsg]);

  // Composer auto-grow (Shift+Enter inserts a newline).
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [composer]);

  // Persist the current chat's draft (debounced).
  useEffect(() => {
    if (!selected) return;
    const conv = selected;
    const text = composer;
    const t = window.setTimeout(() => writeDraft(conv, text), 500);
    return () => window.clearTimeout(t);
  }, [composer, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  // Voice-note recording timer (auto-stops at 2 minutes).
  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => {
      const rec = recRef.current;
      if (!rec) return;
      const s = Math.floor((Date.now() - rec.startedAt) / 1000);
      setRecSecs(s);
      if (s >= 120) stopRecording(true);
    }, 500);
    return () => window.clearInterval(t);
  }, [recording]); // eslint-disable-line react-hooks/exhaustive-deps

  // GIF search (debounced) while the picker is open.
  useEffect(() => {
    if (!showGif || !gifEnabled || !gifApiKey) return;
    const reqId = ++gifReqRef.current;
    const t = window.setTimeout(() => { void searchGifs(gifQuery, reqId); }, gifQuery ? 400 : 0);
    return () => window.clearTimeout(t);
  }, [showGif, gifQuery, gifEnabled, gifApiKey, gifProvider]); // eslint-disable-line react-hooks/exhaustive-deps

  // App version (Settings > Updates / About) + one silent auto-check.
  useEffect(() => {
    call<string>("get_app_version").then((v) => setAppVersion(v)).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!appVersion || autoCheckedRef.current) return;
    autoCheckedRef.current = true;
    try {
      if (localStorage.getItem("roat_auto_update") !== "0") void runUpdateCheck(false);
    } catch { /* ignore */ }
  }, [appVersion, runUpdateCheck]);

  // Paste images anywhere while a chat is open (composer focus not required;
  // never hijack pastes into other text fields).
  useEffect(() => {
    if (!snap?.unlocked || snap.ui_locked) return;
    const onPaste = (e: ClipboardEvent) => {
      if (!selected || modal) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA") && target !== composerRef.current) return;
      const files: File[] = [];
      const items = e.clipboardData?.items;
      if (items) { for (let i = 0; i < items.length; i++) { const it = items[i]; if (it.kind === "file") { const f = it.getAsFile(); if (f) files.push(f); } } }
      if (!files.length && e.clipboardData) { for (const f of Array.from(e.clipboardData.files)) files.push(f); }
      if (files.length) { e.preventDefault(); void addFiles(files); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [selected, snap?.unlocked, snap?.ui_locked, modal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mark the open conversation read as new messages arrive in it (clears the
  // sidebar badge immediately and sends read receipts while you watch).
  useEffect(() => {
    if (!selected || !snap?.unlocked) return;
    const hist = snap.history?.[selected] ?? [];
    const unread = hist.filter((m) => m.dir === "in" && !m.read);
    if (!unread.length) return;
    const sig = `${selected}:${unread[unread.length - 1].id}`;
    if (readAttemptRef.current === sig) return;
    readAttemptRef.current = sig;
    void call("read_conversation", { conv: selected })
      .then(() => refresh())
      .catch(() => { readAttemptRef.current = ""; });
  }, [selected, snap, refresh]);

  // Stick to the bottom: on chat switch, when the user is already near the
  // bottom, and always right after sending a message.
  useEffect(() => {
    const el = msgScrollRef.current;
    if (!el) return;
    const hist = snap?.history?.[selected] ?? [];
    const last = hist[hist.length - 1];
    const convChanged = prevConvRef.current !== selected;
    const newMsg = !!last && last.id !== prevLastRef.current;
    const typingNow = (snap?.typing ?? []).some((k) => k === selected || k.startsWith(`${selected}:`));
    const typingAppeared = typingNow && !prevTypingRef.current;
    prevTypingRef.current = typingNow;
    prevConvRef.current = selected;
    if (last) prevLastRef.current = last.id;
    if (convChanged) {
      stickRef.current = true;
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
      return;
    }
    if ((newMsg && (stickRef.current || last?.dir === "out")) || (typingAppeared && stickRef.current)) {
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    }
  }, [selected, snap]);

  // Desktop notifications for incoming messages / friend requests, skipped
  // for the chat you're currently viewing with the window focused.
  useEffect(() => {
    const onFocus = () => { focusedRef.current = true; };
    const onBlur = () => { focusedRef.current = false; };
    const onVis = () => { focusedRef.current = document.visibilityState === "visible"; };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    const hist = snap?.history ?? {};
    const seedNow = () => {
      const map = new Map<string, Set<string>>();
      for (const [conv, msgs] of Object.entries(hist)) {
        map.set(conv, new Set(msgs.filter((m) => m.dir === "in").map((m) => m.id)));
      }
      seenMsgIdsRef.current = map;
      prevReqCountRef.current = (snap?.friend_requests ?? []).length;
      prevUnacceptedRacksRef.current = (snap?.racks ?? []).filter((r) => !r.accepted).length;
    };
    if (!snap || !snap.unlocked) return;
    if (!seededRef.current) {
      seededRef.current = true;
      seedNow();
      return;
    }
    const fresh: { conv: string; m: Msg }[] = [];
    for (const [conv, msgs] of Object.entries(hist)) {
      const seen = seenMsgIdsRef.current.get(conv) ?? new Set<string>();
      const next = new Set(seen);
      for (const m of msgs) {
        if (m.dir !== "in") continue;
        if (!seen.has(m.id)) fresh.push({ conv, m });
        next.add(m.id);
      }
      seenMsgIdsRef.current.set(conv, next);
    }
    const reqCount = (snap.friend_requests ?? []).length;
    const newRequest = reqCount > prevReqCountRef.current;
    prevReqCountRef.current = reqCount;
    const unacceptedRacks = (snap.racks ?? []).filter((r) => !r.accepted).length;
    const newRackInvite = unacceptedRacks > prevUnacceptedRacksRef.current;
    prevUnacceptedRacksRef.current = unacceptedRacks;
    if (!notifEnabledRef.current) return;
    if (notifSoundRef.current && (newRequest || newRackInvite || fresh.some(({ conv }) => !(conv === selectedRef.current && focusedRef.current) && !(snap.muted ?? []).includes(conv)))) playPop();
    if (newRequest) void fireNotify("Friend request", "Someone sent you a friend request");
    if (newRackInvite) void fireNotify("Server invitation", "You've been invited to a server");
    const notifyNow = fresh.filter(({ conv }) => !(conv === selectedRef.current && focusedRef.current) && !(snap.muted ?? []).includes(conv));
    if (notifyNow.length === 1) {
      const { conv, m } = notifyNow[0];
      const title = conv.startsWith("group:")
        ? (snap.groups ?? []).find((g) => `group:${g.group_id}` === conv)?.name ?? "Group"
        : (snap.contacts ?? []).find((c) => c.userid === conv)?.name || shortId(conv);
      const preview = notifPreviewRef.current
        ? (m.file ? `Sent a file: ${m.file.name}` : m.body.slice(0, 120) || "New message")
        : "New message";
      const mentioned = (m.mentions ?? []).includes(snap.userid ?? "");
      void fireNotify(title, mentioned ? `Mentioned you: ${preview}` : preview);
    } else if (notifyNow.length > 1) {
      void fireNotify("roat", `${notifyNow.length} new messages`);
    }
  }, [snap, fireNotify]);

  async function act(fn: () => Promise<void>, okMsg?: string) {
    setBusy(true);
    try {
      await fn();
      await refresh();
      if (okMsg) showToast(okMsg);
    } catch (e) {
      const raw = String(e);
      setError(
        raw === "locked" ? "roat is locked — unlock and try again."
        : raw === "core_busy" ? "Syncing mailboxes — try again in a moment."
        : raw.includes("invalid recovery phrase") || raw.includes("wrong passphrase") || raw.includes("wrong recovery phrase") ? "That recovery phrase doesn't unlock this account."
        : raw.includes("card userid does not match") ? "This card doesn't match its user ID — ask them to resend it."
        : raw.includes("unknown contact") ? "You don't have this person's keys yet — exchange contact cards first."
        : raw,
      );
    } finally {
      setBusy(false);
    }
  }

  async function generatePhrase() {
    await act(async () => {
      const p = await call<string>("generate_recovery_phrase");
      setPhrase(p);
      setSavedPhrase(false);
      setStep(1);
    });
  }

  async function createFromPhrase(phraseText: string) {
    let ok = false;
    await act(async () => {
      await call("create_identity", { phrase: normPhrase(phraseText), displayName });
      ok = true;
      setPhrase("");
      setRestorePhrase("");
      setWizardRestore(false);
      setStep(0);
    }, "Identity created");
    if (ok) setSetupStage(3);
  }

  async function applyWizardNetwork() {
    try {
      const node = (localStorage.getItem("roat_setup_node") || "").trim();
      const hub = (localStorage.getItem("roat_setup_hub") || "").trim();
      if (node) await call("set_relays", { addrsCsv: node }).catch(() => undefined);
      if (hub) await call("set_hubs", { csv: hub }).catch(() => undefined);
      localStorage.removeItem("roat_setup_node");
      localStorage.removeItem("roat_setup_hub");
    } catch { /* network config is optional; Settings stays available */ }
    setSetupStage(0);
    setStep(0);
    setWizardRestore(false);
  }

  async function unlock() {
    await act(async () => { await call("unlock", { phrase: normPhrase(unlockPhrase) }); setUnlockPhrase(""); }, "Unlocked");
  }

  async function openConv(conv: string) {
    const prev = selectedRef.current;
    if (prev && prev !== conv) {
      writeDraft(prev, composer);
      if (lastTypingRef.current !== 0) {
        lastTypingRef.current = 0;
        void call("send_typing_stop", { conv: prev }).catch(() => undefined);
      }
    }
    setSelected(conv);
    setInfoConv(conv);
    try { localStorage.setItem("roat_last_conv", conv); } catch { /* ignore */ }
    const firstUnread = (snap?.history?.[conv] ?? []).find((x) => x.dir === "in" && !x.read);
    setUnreadAnchor(firstUnread?.id ?? null);
    setComposer(prev && prev !== conv ? (drafts[conv] ?? "") : composer);
    setReplyMsg(null); setEditMsg(null); setPendingFiles([]); setReactFor(null); setSeenByFor(null);
    setChatQuery(""); setShowChatSearch(false); setShowEmoji(false); setShowGif(false); setMentionToken(null); setShortcodeToken(null);
    window.requestAnimationFrame(() => composerRef.current?.focus());
    try { await call("read_conversation", { conv }); await refresh(); } catch { /* ignore */ }
  }

  function onComposerChange(v: string) {
    setComposer(v);
    if (!selected) return;
    if (v.length > 0) {
      const now = Date.now();
      if (now - lastTypingRef.current > 2500) {
        lastTypingRef.current = now;
        void call("send_typing", { conv: selected }).catch(() => undefined);
      }
    } else if (lastTypingRef.current !== 0) {
      lastTypingRef.current = 0;
      void call("send_typing_stop", { conv: selected }).catch(() => undefined);
    }
  }

  function currentMention(text: string, cursor: number): { start: number; token: string } | null {
    const upto = text.slice(0, cursor);
    const m = upto.match(/(^|\s)@([^\s@]*)$/);
    if (!m || m.index === undefined) return null;
    return { start: m.index + m[1].length, token: m[2] };
  }

  function syncMention(text: string, cursor: number) {
    const cur = currentMention(text, cursor);
    if (cur) { setMentionToken(cur.token); setMentionIdx(0); } else setMentionToken(null);
  }

  function acceptMention(cand: { userid: string; name: string }) {
    const input = composerRef.current;
    const cursor = input?.selectionStart ?? composer.length;
    const cur = currentMention(composer, cursor);
    if (!cur) return;
    const insert = `@${cand.name} `;
    const next = composer.slice(0, cur.start) + insert + composer.slice(cursor);
    setComposer(next);
    setMentionToken(null);
    requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(cur.start + insert.length, cur.start + insert.length); });
  }

  function currentShortcode(text: string, cursor: number): { start: number; token: string } | null {
    const upto = text.slice(0, cursor);
    const m = upto.match(/(?:^|\s):([a-z0-9_+-]*)$/i);
    if (!m || m.index === undefined) return null;
    return { start: m.index + m[0].indexOf(":"), token: m[1] };
  }

  function syncShortcode(text: string, cursor: number) {
    const cur = currentShortcode(text, cursor);
    if (cur && cur.token.length > 0) { setShortcodeToken(cur.token); setShortcodeIdx(0); setMentionToken(null); }
    else setShortcodeToken(null);
  }

  function acceptShortcode(em: string) {
    const input = composerRef.current;
    const cursor = input?.selectionStart ?? composer.length;
    const cur = currentShortcode(composer, cursor);
    if (!cur) return;
    const next = composer.slice(0, cur.start) + em + composer.slice(cursor);
    setComposer(next);
    setShortcodeToken(null);
    requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(cur.start + em.length, cur.start + em.length); });
  }

  function insertEmoji(em: string) {
    const input = composerRef.current;
    if (input) {
      const start = input.selectionStart ?? composer.length;
      const end = input.selectionEnd ?? composer.length;
      const next = composer.slice(0, start) + em + composer.slice(end);
      setComposer(next);
      requestAnimationFrame(() => {
        input.focus();
        input.setSelectionRange(start + em.length, start + em.length);
      });
    } else {
      setComposer((v) => v + em);
    }
  }

  function beginSidebarDrag(e: ReactPointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidthRef.current;
    const onMove = (ev: PointerEvent) => {
      const next = Math.min(520, Math.max(72, startW + (ev.clientX - startX)));
      sidebarWidthRef.current = next;
      setSidebarWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      try { localStorage.setItem("roat_sidebar_width", String(sidebarWidthRef.current)); } catch { /* ignore */ }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  async function send() {
    let body = composer.trim();
    const slash = body.match(/^\/(shrug|tableflip|unflip|lenny|owo)(?:\s+([\s\S]*))?$/);
    if (slash && pendingFiles.length === 0) {
      const rest = slash[2] ?? "";
      const tables: Record<string, string> = { shrug: "¯\\_(ツ)_/¯", tableflip: "(╯°□°)╯︵ ┻━┻", unflip: "┬─┬ ノ( ゜-゜ノ)", lenny: "( ͡° ͜ʖ ͡°)", owo: "OwO" };
      body = `${tables[slash[1]] ?? ""}${rest ? ` ${rest}` : ""}`.trim();
    }
    if (!selected || (!body && pendingFiles.length === 0)) return;
    if (sending) return;
    const mentions = mentionCandidatesRef.current.filter((c) => body.includes(`@${c.name}`)).map((c) => c.userid);
    if (lastTypingRef.current !== 0) {
      lastTypingRef.current = 0;
      void call("send_typing_stop", { conv: selected }).catch(() => undefined);
    }
    writeDraft(selected, "");
    stickRef.current = true;
    setMentionToken(null);
    setShortcodeToken(null);
    setComposer("");
    const files = pendingFiles;
    setPendingFiles([]);
    const tempIds: string[] = [];
    if (editMsg) {
      setEchoEdits((prev) => ({ ...prev, [editMsg.id]: body }));
    } else {
      const base: Partial<Msg> = { dir: "out", from_userid: snap?.userid, ts: Date.now(), delivered: false, sent: false, read: false, pending: true, mentions, reply_to: replyMsg?.id, reply_from: replyMsg?.from_userid, reply_body: replyMsg ? (replyMsg.body || replyMsg.file?.name || "") : undefined };
      if (files.length === 0) {
        const id = `echo-${Date.now()}`;
        tempIds.push(id);
        setEchoes((prev) => [...prev, { conv: selected, msg: { ...base, id, body } as Msg }]);
      } else {
        files.forEach((f, fi) => {
          const id = `echo-${Date.now()}-${fi}`;
          tempIds.push(id);
          setEchoes((prev) => [...prev, { conv: selected, msg: { ...base, id, body: fi === 0 ? body : "", file: f, reply_to: fi === 0 ? base.reply_to : undefined, reply_from: fi === 0 ? base.reply_from : undefined, reply_body: fi === 0 ? base.reply_body : undefined } as Msg }]);
        });
      }
    }
    setSending(true);
    await act(async () => {
      if (editMsg) {
        await call("send_edit", { conv: selected, targetId: editMsg.id, body, mentions });
        setEditMsg(null);
        return;
      }
      if (files.length === 0) {
        const args = {
          body,
          replyToId: replyMsg?.id ?? null,
          fileName: null,
          fileMime: null,
          fileDataB64: null,
          mentions,
        };
        if (selected.startsWith("group:")) {
          await call("send_group", { groupId: selected.slice(6), ...args });
        } else {
          await call("send_dm", { toUserid: selected, ...args });
        }
      } else {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const args = {
            body: i === 0 ? body : "",
            replyToId: i === 0 ? (replyMsg?.id ?? null) : null,
            fileName: f.name,
            fileMime: f.mime,
            fileDataB64: f.data_b64,
            mentions: i === 0 ? mentions : [],
          };
          if (selected.startsWith("group:")) {
            await call("send_group", { groupId: selected.slice(6), ...args });
          } else {
            await call("send_dm", { toUserid: selected, ...args });
          }
          setReplyMsg(null);
        }
      }
    });
    if (tempIds.length) setEchoes((prev) => prev.filter((e) => !tempIds.includes(e.msg.id)));
    if (editMsg) setEchoEdits((prev) => { const next = { ...prev }; delete next[editMsg.id]; return next; });
    setSending(false);
  }

  function blobToB64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      // Convert standard base64 to base64url (no pad) so strict decoders accept it.
      r.onload = () => resolve((String(r.result ?? "").split(",")[1] ?? "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  async function processFile(file: File): Promise<PendingFile | null> {
    const tooLarge = () => { showToast(`"${file.name}" is too large (max ${fmtBytes(MAX_FILE)} after compression)`); return null; };
    if (file.type.startsWith("image/") && file.type !== "image/gif" && file.size > MAX_FILE) {
      try {
        const bitmap = await createImageBitmap(file);
        for (const [maxDim, quality] of [[1600, 0.82], [1200, 0.65], [1000, 0.5], [800, 0.42]] as const) {
          const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) break;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
          if (blob && blob.size <= MAX_FILE) {
            return { name: file.name.replace(/\.[^.]+$/, "") + ".jpg", mime: "image/jpeg", size: blob.size, data_b64: await blobToB64(blob) };
          }
        }
        return tooLarge();
      } catch {
        return tooLarge();
      }
    }
    if (file.size > MAX_FILE) return tooLarge();
    return { name: file.name, mime: file.type || "application/octet-stream", size: file.size, data_b64: await blobToB64(file) };
  }

  async function addFiles(list: FileList | File[] | null) {
    if (!list || list.length === 0) return;
    const ready: PendingFile[] = [];
    for (const f of Array.from(list as ArrayLike<File>)) {
      const pf = await processFile(f);
      if (pf) ready.push(pf);
    }
    if (ready.length) setPendingFiles((v) => [...v, ...ready].slice(0, 10));
  }

  async function uploadProfilePic(file: File) {
    try {
      const bitmap = await createImageBitmap(file);
      const S = 224;
      const scale = Math.max(S / bitmap.width, S / bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = S;
      canvas.height = S;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, S, S);
      ctx.drawImage(bitmap, (S - bitmap.width * scale) / 2, (S - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
      if (!blob) { showToast("Could not read that image"); return; }
      const b64 = await blobToB64(blob);
      await act(async () => { await call("set_profile_pic", { picB64: b64 }); }, "Profile picture saved");
    } catch (e) { setError(String(e)); }
  }

  async function fileToPicB64(file: File): Promise<string | null> {
    try {
      const bitmap = await createImageBitmap(file);
      const S = 224;
      const scale = Math.max(S / bitmap.width, S / bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = S;
      canvas.height = S;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, S, S);
      ctx.drawImage(bitmap, (S - bitmap.width * scale) / 2, (S - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.82));
      if (!blob) return null;
      return blobToB64(blob);
    } catch { return null; }
  }

  async function pickRackPic(file: File) {
    const b64 = await fileToPicB64(file);
    if (b64) setRackPicDraft(b64);
    else showToast("Could not read that image");
  }

  function exportAppearance() {
    const payload = { v: 2, theme, preset: accentPresetId, custom: accentCustom, pattern: wallpaperPattern, layout: chatLayout, bg: chatBg, shape: bubbleShape, width: chatWidth, font: fontId, compact: densityCompact };
    const code = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    void copyText(code, "Appearance code copied");
  }

  function importAppearance() {
    try {
      let b64 = appearanceCode.trim().replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const payload = JSON.parse(decodeURIComponent(escape(atob(b64)))) as { theme?: string; preset?: string; custom?: string; pattern?: string; layout?: string; bg?: string; shape?: string; width?: string; font?: string; compact?: boolean };
      if (payload.theme === "light" || payload.theme === "dark" || payload.theme === "amoled" || payload.theme === "system") setTheme(payload.theme);
      if (typeof payload.preset === "string" && ACCENT_PRESETS.some((p) => p.id === payload.preset)) setAccentPresetId(payload.preset);
      if (typeof payload.custom === "string") setAccentCustom(payload.custom);
      if (payload.pattern && ["dots", "grid", "matrix", "gradient", "none"].includes(payload.pattern)) setWallpaperPattern(payload.pattern as "dots" | "grid" | "gradient" | "matrix" | "none");
      if (payload.layout === "oneway" || payload.layout === "normal") setChatLayout(payload.layout);
      if (payload.shape === "rounded" || payload.shape === "sharp" || payload.shape === "pill") setBubbleShape(payload.shape);
      if (payload.width === "narrow" || payload.width === "default" || payload.width === "wide") setChatWidth(payload.width);
      if (typeof payload.font === "string" && FONT_OPTIONS.some((f) => f.id === payload.font)) setFontId(payload.font);
      if (typeof payload.compact === "boolean") setDensityCompact(payload.compact);
      if (typeof payload.bg === "string") setChatBg(payload.bg);
      setAppearanceCode("");
      showToast("Appearance imported");
    } catch {
      showToast("That code doesn't look valid");
    }
  }

  async function fetchGifs(q: string, provider: string, key: string, limit = 24): Promise<GifItem[]> {
    if (provider === "klippy") {
      const endpoint = q.trim() ? "https://api.klippy.com/v1/gifs/search" : "https://api.klippy.com/v1/gifs/trending";
      const url = `${endpoint}?api_key=${encodeURIComponent(key)}&per_page=${limit}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Klippy returned ${r.status}`);
      const j = (await r.json()) as { data?: { title?: string; images?: Record<string, { url?: string } | undefined> }[] };
      return (j.data ?? []).map((it) => {
        const imgs = it.images ?? {};
        const full = imgs.downsized?.url ?? imgs.fixed_height?.url ?? imgs.original?.url ?? "";
        return { full, preview: imgs.fixed_height_small?.url ?? imgs.downsized?.url ?? full, title: it.title ?? "GIF" };
      }).filter((g) => g.full);
    }
    const endpoint = q.trim() ? "https://api.giphy.com/v1/gifs/search" : "https://api.giphy.com/v1/gifs/trending";
    const url = `${endpoint}?api_key=${encodeURIComponent(key)}&limit=${limit}&rating=g${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`GIPHY returned ${r.status}`);
    const j = (await r.json()) as { data?: { title?: string; images?: Record<string, { url?: string } | undefined> }[] };
    return (j.data ?? []).map((it) => {
      const imgs = it.images ?? {};
      const full = imgs.downsized?.url ?? imgs.fixed_height?.url ?? imgs.original?.url ?? "";
      return { full, preview: imgs.fixed_height_small?.url ?? imgs.downsized?.url ?? full, title: it.title ?? "GIF" };
    }).filter((g) => g.full);
  }

  async function searchGifs(q: string, reqId?: number) {
    setGifLoading(true);
    setGifError("");
    try {
      const results = await fetchGifs(q, gifProvider, gifApiKey, 24);
      if (reqId !== undefined && reqId !== gifReqRef.current) return;
      setGifResults(results);
    } catch (e) {
      if (reqId !== undefined && reqId !== gifReqRef.current) return;
      setGifError(String(e));
      setGifResults([]);
    } finally {
      if (reqId === undefined || reqId === gifReqRef.current) setGifLoading(false);
    }
  }

  function toggleFavGif(g: GifItem) {
    setFavGifs((prev) => {
      const exists = prev.some((x) => x.full === g.full);
      const next = exists ? prev.filter((x) => x.full !== g.full) : [{ full: g.full, preview: g.preview || g.full, title: g.title || "Favorite" }, ...prev].slice(0, 48);
      try { localStorage.setItem("roat_fav_gifs", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  function insertGifLink(g: GifItem) {
    const pre = composer && !/\s$/.test(composer) ? " " : "";
    insertEmoji(`${pre}${g.full} `);
    setShowGif(false);
    showToast("GIF link added — press send");
  }

  async function testGifKey() {
    setGifTesting(true);
    setGifTestMsg("");
    try {
      const results = await fetchGifs("", gifProvider, gifApiKey, 1);
      setGifTestMsg(results.length ? "Connection OK — GIFs are ready." : "Connected, but no results came back.");
    } catch (e) {
      setGifTestMsg(`Failed: ${String(e)}`);
    } finally {
      setGifTesting(false);
    }
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recRef.current = { recorder, stream, chunks, startedAt: Date.now() };
      recorder.start(250);
      setRecording(true);
      setRecSecs(0);
    } catch {
      showToast("Microphone permission denied");
    }
  }

  function stopRecording(send: boolean) {
    const rec = recRef.current;
    if (!rec) return;
    recRef.current = null;
    setRecording(false);
    rec.stream.getTracks().forEach((t) => t.stop());
    rec.recorder.onstop = () => {
      if (!send) return;
      const blob = new Blob(rec.chunks, { type: rec.recorder.mimeType || "audio/webm" });
      if (blob.size > MAX_FILE) {
        showToast(`Voice note too large (max ${fmtBytes(MAX_FILE)})`);
        return;
      }
      void (async () => {
        const b64 = await blobToB64(blob);
        const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
        setPendingFiles((v) => [...v, { name: `voice-${Date.now()}.${ext}`, mime: blob.type || "audio/webm", size: blob.size, data_b64: b64 }].slice(0, 10));
        showToast("Voice note attached — press send");
        composerRef.current?.focus();
      })();
    };
    try { rec.recorder.stop(); } catch { /* already stopped */ }
  }

  async function uploadBgImage(file: File) {
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", 0.78);
      setBgImage(url);
      try {
        localStorage.setItem("roat_bg_image", url);
        showToast("Background image set");
      } catch {
        showToast("Background applied for this session only (too large to save)");
      }
    } catch {
      showToast("Could not read that image");
    }
  }

  async function toggleReaction(conv: string, m: Msg, emoji: string) {
    const own = snap?.userid ? m.reactions?.[snap.userid] : undefined;
    const next = own === emoji ? "" : emoji;
    setReactFor(null);
    setReactionBusy(true);
    try {
      await call("send_reaction", { conv, targetId: m.id, emoji: next });
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setReactionBusy(false);
    }
  }

  const entries = useMemo<Entry[]>(() => {
    if (!snap) return [];
    const pinnedLocal = new Set(snap.pinned ?? []);
    const archivedLocal = new Set(snap.archived ?? []);
    const mutedLocal = new Set(snap.muted ?? []);
    const unreadLocal = (conv: string) => (snap.history?.[conv] ?? []).filter((m) => m.dir === "in" && !m.read).length;
    return [
      ...(snap.contacts ?? []).map((c) => {
        const conv = c.userid;
        const hist = snap.history?.[conv] ?? [];
        return { conv, title: c.name || shortId(c.userid), avatarId: c.userid, isGroup: false, contact: c, relayState: c.relay_state, last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadLocal(conv), pinned: pinnedLocal.has(conv), archived: archivedLocal.has(conv), muted: mutedLocal.has(conv) };
      }),
      ...(snap.groups ?? []).map((g) => {
        const conv = `group:${g.group_id}`;
        const hist = snap.history?.[conv] ?? [];
        return { conv, title: g.name, avatarId: g.group_id, isGroup: true, group: g, relayState: g.relay_state, last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadLocal(conv), pinned: pinnedLocal.has(conv), archived: archivedLocal.has(conv), muted: mutedLocal.has(conv) };
      }),
    ];
  }, [snap, selected]);

  // Hoisted above the skeleton/onboarding early returns: hooks after a
  // conditional return change count between renders (React error #310,
  // whole tree unmounts to a black screen on first snapshot).
  const starredMsgs = useMemo(() => Object.entries(snap?.history ?? {}).flatMap(([conv, msgs]) => msgs.filter((m) => m.starred).map((m) => ({ conv, m }))).sort((a, b) => b.m.ts - a.m.ts).slice(0, 50), [snap]);

  const resetButton = (
    <button
      className="btn-ghost justify-center !text-[#ff8a7a]"
      onClick={() => {
        if (!resetArmed) { setResetArmed(true); showToast("Tap Forget again to remove this account from this device"); return; }
        void act(async () => { await call("forget_account"); setResetArmed(false); setSelected(""); });
      }}
    >
      {resetArmed ? "Tap again to forget this account on this device" : "Forget account"}
    </button>
  );

  const toastEl = toast ? <div className="toast" role="status" aria-live="polite">{toast}</div> : null;
  const errEl = error ? (
    <div role="alert" className="fixed top-12 left-1/2 -translate-x-1/2 z-[70] bg-[#402020] text-[#ffb4a8] rounded-md px-4 py-2.5 text-sm font-semibold shadow-xl cursor-pointer max-w-[85vw]" onClick={() => setError("")}>
      {error}
    </div>
  ) : null;

  if (!snap) {
    return (
      <div className={`h-screen w-screen bg-[#111111] flex flex-col overflow-hidden ${resolvedTheme === "light" ? "theme-light" : resolvedTheme === "amoled" ? "theme-amoled" : ""}`} aria-busy="true">
        <WindowChrome className="fixed top-0 inset-x-0 z-[95]" />
        <div className="flex flex-1 min-h-0 w-full pt-9">
          <div className="w-[340px] max-w-[42vw] shrink-0 p-4 flex flex-col gap-3 border-r border-white/[0.06]">
            <div className="skeleton h-9 rounded-md w-full" />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex gap-3 items-center">
                <div className="skeleton w-11 h-11 rounded-md shrink-0" />
                <div className="flex-1 flex flex-col gap-2 min-w-0">
                  <div className="skeleton h-3.5 rounded w-3/5" />
                  <div className="skeleton h-3 rounded w-4/5" />
                </div>
              </div>
            ))}
          </div>
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="h-14 shrink-0 border-b border-white/[0.06] flex items-center gap-3 px-4">
              <div className="skeleton w-10 h-10 rounded-md shrink-0" />
              <div className="skeleton h-4 rounded w-32" />
            </div>
            <div className="flex-1 p-5 flex flex-col gap-2 justify-end overflow-hidden">
              <div className="skeleton h-10 rounded-md w-[220px] max-w-[70%]" />
              <div className="skeleton h-10 rounded-md w-[300px] max-w-[75%] self-end" />
              <div className="skeleton h-10 rounded-md w-[170px] max-w-[60%]" />
              <div className="skeleton h-14 rounded-md w-[340px] max-w-[80%] self-end" />
            </div>
            <div className="p-4 shrink-0"><div className="skeleton h-11 rounded-md w-full" /></div>
          </div>
        </div>
        {errEl}
        {error && (
          <div className="flex justify-center pb-4 shrink-0">
            <button type="button" className="btn" onClick={() => void refresh()}>Retry</button>
          </div>
        )}
        {toastEl}
        <p className="sr-only">Loading roat...</p>
      </div>
    );
  }

  // ---------- onboarding ----------
  if (!snap.unlocked && !snap.has_saved) {
    const words = phrase.split(/\s+/).filter(Boolean);
    return (
      <div className={`h-screen w-screen bg-[#111111] flex items-center justify-center relative overflow-hidden p-4 ${resolvedTheme === "light" ? "theme-light" : resolvedTheme === "amoled" ? "theme-amoled" : ""}`}>
        <WindowChrome className="fixed top-0 inset-x-0 z-[95]" />
        <div key={`setup-${setupStage}-${step}`} className="relative w-[480px] max-w-[94vw] rounded-md bg-[#1a1a1a] p-8 shadow-[0_12px_32px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.06] flex flex-col gap-4 fade-up max-h-[92vh] overflow-y-auto">
          <div className="flex items-center gap-4">
            <img src="/logo.png" alt="roat logo" className="w-12 h-12 rounded-md shadow-lg select-none" />
            <div>
              <h1 className="font-display font-semibold text-[28px] leading-none m-0">roat</h1>
              <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">Decentralized messenger. No accounts, no central server.</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 justify-center" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (<span key={i} className={`h-1.5 rounded-full transition-colors duration-300 ${i <= setupStage ? "w-6 badge-accent" : "w-1.5 bg-white/20"}`} />))}
          </div>
          {setupStage === 0 && (
            <>
              <h2 className="font-display font-semibold text-[22px] m-0">Make it yours</h2>
              <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Choose a theme, accent color and chat wallpaper. Everything can be changed later in Settings.</p>
              <label className="text-[13px] font-semibold text-[#d4d4d4]">Theme</label>
              <div className="flex bg-[#111111] rounded-md p-0.5 self-start">
                {([["dark", "Dark"], ["light", "Light"], ["amoled", "AMOLED"], ["system", "System"]] as const).map(([v, l]) => (
                  <button key={v} onClick={() => setTheme(v)} className={`px-4 py-1.5 rounded text-sm font-semibold transition-colors ${theme === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                ))}
              </div>
              <label className="text-[13px] font-semibold text-[#d4d4d4]">Accent color</label>
              <div className="flex items-center gap-2.5 flex-wrap">
                {ACCENT_PRESETS.map((p) => (
                  <button key={p.id} title={p.name} aria-label={p.name} onClick={() => { setAccentPresetId(p.id); setAccentCustom(""); }} className={`w-9 h-9 rounded-full ${!accentCustom && accentPresetId === p.id ? "ring-2 ring-white/80 ring-offset-2 ring-offset-[#1a1a1a]" : ""}`} style={{ background: p.accent }} />
                ))}
                <label className="flex items-center gap-2 text-sm cursor-pointer ml-1"><input type="color" title="Custom accent" aria-label="Custom accent" value={accentCustom || "#38bdf8"} onChange={(e) => setAccentCustom(e.target.value)} className="w-9 h-9 rounded-full cursor-pointer bg-transparent border border-white/20 p-0.5" /> Custom</label>
              </div>
              <label className="text-[13px] font-semibold text-[#d4d4d4]">Chat wallpaper</label>
              <div className="flex bg-[#111111] rounded-md p-0.5 self-start flex-wrap">
                {([["dots", "Dots"], ["grid", "Grid"], ["matrix", "Matrix"], ["gradient", "Gradient"], ["none", "None"]] as const).map(([v, l]) => (
                  <button key={v} onClick={() => setWallpaperPattern(v)} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${wallpaperPattern === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                ))}
              </div>
              <button className="btn-primary w-full" style={{ padding: "12px 18px" }} onClick={() => setSetupStage(1)}>Continue</button>
            </>
          )}
          {setupStage === 1 && (
            <>
              <h2 className="font-display font-semibold text-[22px] m-0">Connect to the network</h2>
              <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Relay nodes store your sealed mailboxes; hubs list live nodes. Both are optional now — add or change them anytime in Settings &gt; Network.</p>
              <label className="text-[13px] font-semibold text-[#d4d4d4]">Relay node (optional)</label>
              <input className="field font-mono !text-[13px]" aria-label="Relay node address" placeholder="host:port or https://relay.example.workers.dev" value={wizardNode} onChange={(e) => setWizardNode(e.target.value)} />
              <label className="text-[13px] font-semibold text-[#d4d4d4]">Hub directory (optional)</label>
              <input className="field font-mono !text-[13px]" aria-label="Hub address" placeholder="hub.example:4002" value={wizardHubAddr} onChange={(e) => setWizardHubAddr(e.target.value)} />
              <input className="field font-mono !text-[13px]" aria-label="Hub fingerprint (recommended)" placeholder="Hub fingerprint (recommended)" value={wizardHubFp} onChange={(e) => setWizardHubFp(e.target.value)} />
              <div className="flex gap-2 items-center">
                <button className="btn-ghost" onClick={() => setSetupStage(0)}>Back</button>
                <span className="flex-1" />
                <button className="btn" onClick={() => { try { localStorage.removeItem("roat_setup_node"); localStorage.removeItem("roat_setup_hub"); } catch {} setSetupStage(2); }}>Skip</button>
                <button className="btn-primary" onClick={() => { try { if (wizardNode.trim()) localStorage.setItem("roat_setup_node", wizardNode.trim()); else localStorage.removeItem("roat_setup_node"); const hAddr = wizardHubAddr.trim(); if (hAddr) localStorage.setItem("roat_setup_hub", wizardHubFp.trim() ? `${hAddr}@${wizardHubFp.trim()}` : hAddr); else localStorage.removeItem("roat_setup_hub"); } catch {} setSetupStage(2); }}>Continue</button>
              </div>
            </>
          )}
          {setupStage === 2 && step === 0 && wizardRestore && (
            <>
              <h2 className="font-display font-semibold text-[22px] m-0">Restore your identity</h2>
              <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Paste the 24-word recovery phrase you saved when you created this identity. It becomes the key to your identity from now on.</p>
              <textarea className="field font-mono !text-sm" rows={4} aria-label="Recovery phrase" placeholder="word1 word2 word3 ..." value={restorePhrase} onChange={(e) => setRestorePhrase(e.target.value)} autoFocus />
              <p className="text-[#a3a3a3] text-xs m-0">{restorePhrase.trim() ? restorePhrase.trim().split(/\s+/).length : 0}/24 words</p>
              <input className="field" aria-label="Display name (optional)" placeholder="Display name (optional)" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={() => { setWizardRestore(false); setRestorePhrase(""); }}>Back</button>
                <button className="btn-primary flex-1" disabled={busy || !restorePhrase.trim()} onClick={() => void createFromPhrase(restorePhrase)}>
                  {busy ? "Restoring..." : "Restore identity"}
                </button>
              </div>
            </>
          )}
          {setupStage === 2 && step === 0 && !wizardRestore && (
            <>
              <div className="flex flex-col gap-4 py-2">
                <div className="flex gap-4 items-start">
                  <span className="text-[#d4d4d4] mt-0.5"><FiShield size={22} /></span>
                  <p className="m-0"><strong className="block text-[15px]">End-to-end encrypted</strong><span className="text-[#8a8a8a] text-sm">Messages sealed with xsro on your device. Relays only carry opaque envelopes in mailboxes.</span></p>
                </div>
                <div className="flex gap-4 items-start">
                  <span className="text-[#d4d4d4] mt-0.5"><FiLock size={22} /></span>
                  <p className="m-0"><strong className="block text-[15px]">You are the account</strong><span className="text-[#8a8a8a] text-sm">Your identity is a keypair generated here. A recovery phrase restores it on any device.</span></p>
                </div>
              </div>
              <input className="field" aria-label="Display name (optional)" placeholder="Display name (optional)" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              <button className="btn-primary w-full" style={{ padding: "13px 18px", fontSize: 16 }} disabled={busy} onClick={() => void generatePhrase()}>
                {busy ? "Generating..." : "Create my identity"}
              </button>
              <p className="text-[#8a8a8a] text-xs text-center m-0">A 24-word recovery phrase will be generated for you automatically. It is the only key to your identity.</p>
              <button className="btn-ghost justify-center" onClick={() => setWizardRestore(true)}>I already have a recovery phrase</button>
            </>
          )}
          {setupStage === 2 && step === 1 && (
            <>
              <h2 className="font-display font-semibold text-[22px] m-0">Your recovery phrase</h2>
              <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Generated just now on this device. Write these 24 words in order, somewhere safe offline. Anyone with them can restore your identity.</p>
              <div className="grid grid-cols-3 gap-2">
                {words.map((w, i) => (
                  <span key={i} className="bg-[#262626] rounded px-3 py-2 text-[14px] font-semibold">
                    <em className="not-italic text-[#d4d4d4] text-xs font-semibold mr-2">{i + 1}</em>{w}
                  </span>
                ))}
              </div>
              <button className="btn self-start" onClick={() => { void copyText(phrase, "Recovery phrase copied"); }}>
                <FiCopy size={15} /> Copy phrase
              </button>
              <label className="flex gap-2.5 items-center text-sm cursor-pointer select-none">
                <input type="checkbox" checked={savedPhrase} onChange={(e) => setSavedPhrase(e.target.checked)} className="w-4 h-4 accent-neutral-300" />
                I saved my recovery phrase
              </label>
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={() => { setStep(0); setPhrase(""); setWizardRestore(false); }}>Back</button>
                <button className="btn-primary flex-1" disabled={busy || !savedPhrase} onClick={() => void createFromPhrase(phrase)}>{busy ? "Creating..." : "Finish setup"}</button>
              </div>
            </>
          )}
          {setupStage === 3 && (
            <>
              <h2 className="font-display font-semibold text-[22px] m-0 text-center">Your identity card</h2>
              <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed text-center">This is you on roat. Share your card so others can add you.</p>
              <div className="flex justify-center py-1">
                <IdentityCard name={snap.display_name || "roat user"} userid={snap.userid ?? ""} senderKeyId={snap.sender_key_id} picB64={snap.profile_pic_b64} />
              </div>
              <div className="flex gap-2">
                <button className="btn flex-1 justify-center" onClick={() => void (async () => { try { const c = await call<string>("export_card"); await copyText(c, "Contact card copied"); } catch (e) { setError(String(e)); } })()}><FiCopy size={15} /> Copy card</button>
                <button className="btn flex-1 justify-center" onClick={() => { void copyText(snap.userid ?? "", "User ID copied"); }}>Copy user ID</button>
              </div>
              <button className="btn-primary w-full" style={{ padding: "12px 18px", fontSize: 16 }} onClick={() => void applyWizardNetwork()}>Enter roat</button>
            </>
          )}
        </div>
        {errEl}{toastEl}
      </div>
    );
  }

  // ---------- unlock ----------
  if (!snap.unlocked) {
    return (
      <div className={`h-screen w-screen bg-[#111111] flex items-center justify-center relative overflow-hidden p-4 ${resolvedTheme === "light" ? "theme-light" : resolvedTheme === "amoled" ? "theme-amoled" : ""}`}>
        <WindowChrome className="fixed top-0 inset-x-0 z-[95]" />
        <div className="relative w-[430px] max-w-[94vw] rounded-md bg-[#1a1a1a] p-8 shadow-[0_12px_32px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.06] flex flex-col gap-4 fade-up">
          <div className="flex items-center gap-4">
            <img src="/logo.png" alt="roat logo" className="w-12 h-12 rounded-md shadow-lg select-none" />
            <div>
              <h1 className="font-display font-semibold text-[24px] leading-none m-0">Welcome back</h1>
              <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">Unlock your messenger.</p>
            </div>
          </div>
          <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Paste your 24-word recovery phrase to unlock. It is the only key roat has: whoever holds it holds this identity.</p>
          <textarea aria-label="Recovery phrase" className="field font-mono !text-sm" rows={3} placeholder="word1 word2 word3 ..." value={unlockPhrase} autoFocus
            onChange={(e) => setUnlockPhrase(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void unlock(); }} />
          <p className="text-[#a3a3a3] text-xs m-0">Press Enter (or Ctrl+Enter) to unlock.{unlockPhrase.trim() ? ` ${unlockPhrase.trim().split(/\s+/).length}/24 words` : ""}</p>
          <button className="btn-primary w-full" style={{ padding: "12px 18px", fontSize: 16 }} disabled={busy || !unlockPhrase.trim()} onClick={() => void unlock()}>Unlock</button>
          {resetButton}
        </div>
        {errEl}{toastEl}
      </div>
    );
  }

  // ---------- PIN lock screen ----------
  if (snap.unlocked && snap.ui_locked) {
    return (
      <div className={`h-screen w-screen bg-[#111111] flex items-center justify-center relative overflow-hidden p-4 ${resolvedTheme === "light" ? "theme-light" : resolvedTheme === "amoled" ? "theme-amoled" : ""}`}>
        <WindowChrome className="fixed top-0 inset-x-0 z-[95]" />
        <div className="relative w-[430px] max-w-[94vw] rounded-md bg-[#1a1a1a] p-8 shadow-[0_12px_32px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.06] flex flex-col gap-4 fade-up">
          <div className="flex items-center gap-4">
            <img src="/logo.png" alt="roat logo" className="w-12 h-12 rounded-md shadow-lg select-none" />
            <div>
              <h1 className="font-display font-semibold text-[24px] leading-none m-0">roat is locked</h1>
              <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">Enter your PIN to continue.</p>
            </div>
            <span className="text-[#8a8a8a] ml-auto"><FiLock size={22} /></span>
          </div>
          <input aria-label="PIN" className="field" type="password" placeholder="PIN" value={lockPinInput} autoFocus
            onChange={(e) => setLockPinInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && lockPinInput) void act(async () => { await call("unlock_pin", { pin: lockPinInput }); setLockPinInput(""); }); }} />
          <button className="btn-primary w-full" style={{ padding: "12px 18px", fontSize: 16 }} disabled={busy || !lockPinInput}
            onClick={() => void act(async () => { await call("unlock_pin", { pin: lockPinInput }); setLockPinInput(""); })}>Unlock</button>
          <p className="text-[#a3a3a3] text-xs text-center m-0 leading-relaxed">Forgot your PIN? Forget account deletes this device copy only. Your recovery phrase can restore the identity anywhere.</p>
          {resetButton}
        </div>
        {errEl}{toastEl}
      </div>
    );
  }

  // ---------- main ----------
  const contacts = snap.contacts ?? [];
  const groups = snap.groups ?? [];
  const racks = snap.racks ?? [];
  const racksSorted = [...racks].sort((a, b) => a.name.localeCompare(b.name));
  const rackedGroupIds = new Set(racks.filter((r) => r.accepted).flatMap((r) => r.groups.map((g) => g.group_id)));
  const infoRackState = racks.find((r) => r.rack_id === infoRack);
  const nameOf = (userid?: string) => {
    if (!userid) return "";
    if (userid === snap.userid) return snap.display_name || "You";
    return contacts.find((c) => c.userid === userid)?.name || shortId(userid);
  };
  const picFor = (userid?: string) => {
    if (!userid) return undefined;
    if (userid === snap.userid) return snap.profile_pic_b64 || undefined;
    const c = contacts.find((x) => x.userid === userid);
    if (c?.pic_b64) return c.pic_b64;
    for (const g of groups) { const d = g.members_detail?.find((x) => x.userid === userid); if (d?.pic_b64) return d.pic_b64; }
    for (const r of racks) { const d = r.members_detail?.find((x) => x.userid === userid); if (d?.pic_b64) return d.pic_b64; }
    return undefined;
  };
  const unreadOf = (conv: string) => (snap.history?.[conv] ?? []).filter((m) => m.dir === "in" && !m.read).length;

  const q = query.trim().toLowerCase();
  const matchesQ = (e: Entry) => !q || e.title.toLowerCase().includes(q) || e.conv.toLowerCase().includes(q);
  const sortEntries = (list: Entry[]) => list.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.last?.ts ?? 0) - (a.last?.ts ?? 0);
  });
  const mainEntries = sortEntries(entries.filter((e) => !e.archived && matchesQ(e) && (chatFilter === "all" || (chatFilter === "unread" ? e.unread > 0 : e.isGroup)) && !(e.isGroup && sidebarWidth >= 120 && rackedGroupIds.has(e.group!.group_id))));
  quickJumpRef.current = (n: number) => { const c = mainEntries[n]; if (c) void openConv(c.conv); };
  const archivedEntries = sortEntries(entries.filter((e) => e.archived && matchesQ(e)));
  const sidebarCollapsed = sidebarWidth < 120;
  const nodeCount = snap.nodes?.length ?? 0;

  const selGroup = selected.startsWith("group:") ? groups.find((g) => g.group_id === selected.slice(6)) : undefined;
  const selContact = contacts.find((c) => c.userid === selected);
  const selRelayState = selGroup ? selGroup.relay_state : selContact?.relay_state;
  const selTitle = selGroup ? selGroup.name : selContact ? (selContact.name || shortId(selContact.userid)) : "";
  const allHistory = [...(selected ? (snap.history?.[selected] ?? []) : []).map((m) => (echoEdits[m.id] ? { ...m, body: echoEdits[m.id], edited: true } : m)), ...echoes.filter((e) => e.conv === selected).map((e) => e.msg)];
  const chatQ = chatQuery.trim().toLowerCase();
  const history = chatQ ? allHistory.filter((m) => m.body.toLowerCase().includes(chatQ) || m.file?.name.toLowerCase().includes(chatQ)) : allHistory;
  const typingUsers: string[] = !selected ? [] : selected.startsWith("group:")
    ? (snap.typing ?? []).filter((k) => k.startsWith(`${selected}:`)).map((k) => k.slice(selected.length + 1))
    : (snap.typing ?? []).includes(selected) ? [selected] : [];
  const typingActive = typingUsers.length > 0;
  const typingLabel = typingUsers.length === 0 ? "" : typingUsers.length === 1 ? (selGroup ? `${nameOf(typingUsers[0])} is typing` : "typing") : typingUsers.length === 2 ? `${nameOf(typingUsers[0])} and ${nameOf(typingUsers[1])} are typing` : "Several people are typing";
  const mentionCandidates = selGroup
    ? selGroup.members.filter((u) => u !== snap.userid).map((u) => ({ userid: u, name: nameOf(u) }))
    : selContact
      ? [{ userid: selContact.userid, name: selContact.name || shortId(selContact.userid) }]
      : [];
  mentionCandidatesRef.current = mentionCandidates;
  const mentionFiltered = mentionToken === null ? [] : mentionCandidates.filter((c) => c.name.toLowerCase().includes(mentionToken.toLowerCase()) || c.userid.toLowerCase().includes(mentionToken.toLowerCase()));
  const chooseEmoji = (em: string, nm: string) => {
    const out = withTone(em, skinTone);
    addRecent(out, nm);
    if (reactTarget) {
      const msg = snap?.history?.[reactTarget.conv]?.find((x) => x.id === reactTarget.id);
      if (msg) void toggleReaction(reactTarget.conv, msg, out);
      setReactTarget(null);
      setShowEmoji(false);
    } else insertEmoji(out);
  };
  const emojiBtn = (em: string, nm: string) => (
    <button key={em + nm} title={nm} aria-label={nm} disabled={reactionBusy} className="text-[21px] p-1 rounded hover:bg-white/10 transition-colors" onMouseEnter={() => setPreviewEmoji({ em: withTone(em, skinTone), nm })} onClick={() => chooseEmoji(em, nm)}>{withTone(em, skinTone)}</button>
  );
  const switcherQ = switcherQuery.trim().toLowerCase();
  const switcherChats = sortEntries(switcherQ ? entries.filter((e) => e.title.toLowerCase().includes(switcherQ) || e.conv.toLowerCase().includes(switcherQ)) : [...entries]);
  const switcherMsgs = switcherQ.length < 2 ? [] : Object.entries(snap.history ?? {})
    .flatMap(([conv, msgs]) => msgs.filter((m) => m.body.toLowerCase().includes(switcherQ) || (m.file?.name ?? "").toLowerCase().includes(switcherQ)).map((m) => ({ conv, m })))
    .sort((a, b) => b.m.ts - a.m.ts)
    .slice(0, 8);
  const switcherPoolLen = switcherChats.length + switcherMsgs.length;
  const flashToMessage = (conv: string, id: string) => {
    void openConv(conv);
    window.setTimeout(() => {
      document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      setHighlightId(id);
      window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1800);
    }, 150);
  };
  const pinnedMsgId = selected ? pinnedMsgs[selected] : undefined;
  const pinnedMsg = pinnedMsgId ? allHistory.find((x) => x.id === pinnedMsgId) : undefined;
  const unreadTotal = entries.reduce((n, e) => n + e.unread, 0);
  const jumpToMatch = (dir: 1 | -1) => {
    if (!history.length) return;
    const next = (((chatSearchIdx + dir) % history.length) + history.length) % history.length;
    setChatSearchIdx(next);
    const target = history[next];
    window.setTimeout(() => {
      document.getElementById(`msg-${target.id}`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      setHighlightId(target.id);
      window.setTimeout(() => setHighlightId((cur) => (cur === target.id ? null : cur)), 1800);
    }, 30);
  };
  function openSettings(tab: SettingsTab) {
    setSettingsTab(tab);
    setModal("settings");
  }

  function openRackInfo(rackId: string) {
    const r = racks.find((x) => x.rack_id === rackId);
    setInfoRack(rackId);
    setShowRackInfo(true);
    setShowInfoPane(false);
    setRackNameDraft(r?.name ?? "");
    setRackDescDraft(r?.description ?? "");
    setRackPicDraft("");
    setRackCardText("");
    setRackDeleteArmed(false);
    setRackGroupSel([]);
    setRackMemberSel([]);
    setRackRemoveArm(null);
    setRackMemberRemoveArm(null);
    setRackLeaveArmed(false);
  }

  function openGroupModalForRack(rackId: string) {
    const r = racks.find((x) => x.rack_id === rackId);
    setGroupForRack(rackId);
    setGroupMembers((r?.members ?? []).filter((u) => u !== snap?.userid && contacts.some((c) => c.userid === u)));
    setGroupName("");
    setModal("group");
  }

  function openSetupReplay() {
    setWizardNode((snap?.nodes ?? []).join(","));
    const hub = (snap?.hubs ?? [])[0] ?? "";
    const [addr, fp] = hub.split("@");
    setWizardHubAddr(addr ?? "");
    setWizardHubFp(fp ?? "");
    setSetupReplayStage(0);
    setShowSetupReplay(true);
    setModal(null);
  }

  async function applyReplayNetwork() {
    try {
      if (wizardNode.trim()) await call("set_relays", { addrsCsv: wizardNode.trim() });
      const h = wizardHubAddr.trim();
      if (h) await call("set_hubs", { csv: wizardHubFp.trim() ? `${h}@${wizardHubFp.trim()}` : h });
      showToast("Network settings saved");
    } catch (e) { setError(String(e)); }
    await refresh();
    setSetupReplayStage(2);
  }

  async function markAllRead() {
    const targets = entries.filter((e) => e.unread > 0).map((e) => e.conv);
    for (const conv of targets) {
      try { await call("read_conversation", { conv }); } catch { /* ignore */ }
    }
    await refresh();
    showToast("All chats marked as read");
  }
  const shortcodeMatches = shortcodeToken === null ? [] : EMOJI_CATS.flatMap((c) => c.emojis).filter(([, nm]) => nm.toLowerCase().includes(shortcodeToken.toLowerCase())).slice(0, 8);

  function previewOf(e: Entry): string {
    const draft = drafts[e.conv];
    if (draft) return `Draft: ${draft}`;
    if (hidePreviews && e.last?.dir === "in") return "🔒 Message hidden";
    const m = e.last;
    if (!m) return e.contact?.pending ? "Friend request sent" : e.isGroup ? `${e.group?.members.length ?? 0} members` : shortId(e.conv);
    if (m.deleted) return "This message was deleted";
    let body = m.body;
    if (!body && m.file) body = m.file.name;
    const prefix = m.dir === "out" ? "You: " : e.isGroup && m.from_userid ? `${nameOf(m.from_userid).split(" ")[0]}: ` : "";
    return prefix + body;
  }

  function renderEntry(e: Entry) {
    const active = selected === e.conv;
    if (sidebarCollapsed) {
      return (
        <button
          type="button"
          key={e.conv}
          title={e.title}
          aria-label={`Open chat with ${e.title}`}
          onClick={(ev) => { if (ev.shiftKey) { void act(async () => { await call("set_pinned", { conv: e.conv, pinned: !e.pinned }); }); } else void openConv(e.conv); }}
          onContextMenu={(ev) => { ev.preventDefault(); setCtxMenu({ x: ev.clientX, y: ev.clientY, kind: "chat", conv: e.conv }); }}
          className="relative mx-auto my-1 cursor-pointer w-fit block bg-transparent border-0 p-0"
        >
          <Avatar name={e.title} userid={e.avatarId} size={44} picB64={e.contact?.pic_b64} />
          {e.relayState === "err" && <span role="img" aria-label="Relay node unreachable" className="absolute -bottom-0.5 -left-0.5 w-3 h-3 rounded-[4px] bg-[#ff8a7a] ring-2 ring-[#1a1a1a]" title="Relay node unreachable — chat frozen until it returns" />}
          {e.unread > 0 &&           <span className="absolute -bottom-0.5 -right-0.5 min-w-5 h-5 px-1 rounded badge-pop badge-accent bg-[#e5e5e5] text-black text-[11px] font-semibold flex items-center justify-center ring-2 ring-[#1a1a1a]">{e.unread}</span>}
          {e.pinned && <span className="absolute -top-1 -right-1 text-[#d4d4d4]"><FiPin size={12} /></span>}
        </button>
      );
    }
    return (
      <div
        key={e.conv}
        tabIndex={0}
        role="button"
        aria-label={`Open chat with ${e.title}`}
        onClick={(ev) => { if (ev.shiftKey) { void act(async () => { await call("set_pinned", { conv: e.conv, pinned: !e.pinned }); }); } else void openConv(e.conv); }}
        onKeyDown={(ev) => { if (ev.target !== ev.currentTarget) return; if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); if (ev.shiftKey) { void act(async () => { await call("set_pinned", { conv: e.conv, pinned: !e.pinned }); }); } else void openConv(e.conv); } }}
        onContextMenu={(ev) => { ev.preventDefault(); setCtxMenu({ x: ev.clientX, y: ev.clientY, kind: "chat", conv: e.conv }); }}
        className={`group/item chat-list-item relative flex items-center gap-3 px-3 py-2.5 rounded-md cursor-pointer transition-colors ${active ? "bg-[#3d3d3d]" : "hover:bg-[#222222]"} ${e.relayState === "err" ? "opacity-60" : ""}`}
      >
        <Avatar name={e.title} userid={e.avatarId} size={46} picB64={e.contact?.pic_b64} />
        <div className="roat-entry-text flex flex-col min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <strong className="text-[15px] font-semibold truncate flex-1">{e.title}</strong>
            {e.relayState === "err" && <span role="img" aria-label="Relay node unreachable" className="w-2.5 h-2.5 rounded-[3px] bg-[#ff8a7a] shrink-0" title="Relay node unreachable — chat frozen until it returns" />}
            {e.relayState === "unknown" && <span role="img" aria-label="Relay node not checked yet" className="w-2.5 h-2.5 rounded-[3px] bg-[#8a8a8a]/40 shrink-0" title="Relay node not checked yet" />}
            {e.pinned && <span className="text-[#d4d4d4] shrink-0"><FiPin size={13} /></span>}
            {e.muted && <span className="text-[#8a8a8a] shrink-0 opacity-60" title="Muted — no alerts from this chat"><FiBell size={13} /></span>}
          </span>
          <span className={`text-[13px] truncate ${drafts[e.conv] ? "text-[#fb923c]" : e.unread > 0 && !active ? "text-white font-medium" : "text-[#8a8a8a]"}`}>{previewOf(e)}</span>
        </div>
        <div className="roat-entry-meta flex flex-col items-end gap-1 shrink-0">
          <span className="text-[11px] text-[#8a8a8a]">{e.last ? fmtListTime(e.last.ts) : ""}</span>
          {e.unread > 0 && <span className="min-w-5 h-5 px-1.5 rounded badge-pop badge-accent bg-[#e5e5e5] text-black text-[11px] font-semibold flex items-center justify-center">{e.unread}</span>}
        </div>
        <div className="absolute right-2 top-1/2 -translate-y-1/2 hidden group-hover/item:flex group-focus-within/item:flex gap-1 bg-[#262626] rounded-md p-0.5 shadow-lg">
          <button className="icon-btn !w-9 !h-9" title={e.pinned ? "Unpin" : "Pin"} aria-label={e.pinned ? "Unpin chat" : "Pin chat"} onClick={(ev) => { ev.stopPropagation(); void act(async () => { await call("set_pinned", { conv: e.conv, pinned: !e.pinned }); }); }}>
            {e.pinned ? <FiPin size={14} /> : <FiPin size={14} />}
          </button>
          <button className="icon-btn !w-9 !h-9" title={e.archived ? "Unarchive" : "Archive"} aria-label={e.archived ? "Unarchive chat" : "Archive chat"} onClick={(ev) => { ev.stopPropagation(); void act(async () => { await call("set_archived", { conv: e.conv, archived: !e.archived }); if (e.archived) setShowArchived(true); }); }}>
            <FiArchive size={14} />
          </button>
        </div>
      </div>
    );
  }

  function reactionChips(conv: string, m: Msg, below = false) {
    const byEmoji = new Map<string, number>();
    for (const em of Object.values(m.reactions ?? {})) byEmoji.set(em, (byEmoji.get(em) ?? 0) + 1);
    if (byEmoji.size === 0) return null;
    return (
      <div className={below ? "flex gap-1 mt-1.5" : "absolute -bottom-2.5 right-2 flex gap-1 z-10"}>
        {[...byEmoji.entries()].map(([em, count]) => (
          <button
            key={em}
            onClick={() => void toggleReaction(conv, m, em)}
            className="bg-[#262626] ring-1 ring-white/10 rounded px-1.5 py-0.5 text-xs shadow flex items-center gap-1 hover:bg-[#2f3f52]"
          >
            <span>{em}</span><span className="font-semibold text-[#d4d4d4]">{count}</span>
          </button>
        ))}
      </div>
    );
  }

  function renderInline(text: string, mentionNames: string[], kp: string): ReactNode[] {
    const inlineCacheKey = `i:${kp}:${mentionNames.join("\u0000")}:${text}`;
    const cachedInline = MD_CACHE.get(inlineCacheKey);
    if (cachedInline) return cachedInline;
    const mentionAlt = mentionNames.length ? `(@(?:${mentionNames.slice().sort((a, b) => b.length - a.length).map(escapeRe).join("|")}))` : "(?!)";
    const pattern = new RegExp([
      "(`{1,2})([\\s\\S]+?)\\1",
      "(\\|\\|[^|\\n]+\\|\\|)",
      "(\\[[^\\]]+\\]\\((?:https?:\\/\\/)[^\\s)]+\\))",
      "((?:https?:\\/\\/|www\\.)[^\\s<]+)",
      "(\\*\\*[^*\\n]+\\*\\*)",
      "(~~[^~\\n]+~~)",
      "(\\*[^*\\n]+\\*)",
      "(_[^_\\n]+_)",
      mentionAlt,
    ].join("|"), "g");
    const out: ReactNode[] = [];
    let last = 0;
    let k = 0;
    let mm: RegExpExecArray | null;
    while ((mm = pattern.exec(text)) !== null) {
      if (mm.index > last) out.push(text.slice(last, mm.index));
      const full = mm[0];
      const key = `${kp}-${k++}`;
      if (mm[2] !== undefined) { let codeText = mm[2]; if (codeText.length > 1 && codeText.startsWith(" ") && codeText.endsWith(" ") && codeText.trim()) codeText = codeText.slice(1, -1); out.push(<code key={key} className="md-code">{codeText}</code>); }
      else if (mm[3]) out.push(<Spoiler key={key}>{renderInline(full.slice(2, -2), mentionNames, key)}</Spoiler>);
      else if (mm[4]) {
        const lm = full.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        const kind = lm ? mediaKind(lm[2]) : null;
        if (!lm) out.push(full);
        else if (kind === "image") out.push(<span key={key} className="block my-1"><LazyImage src={lm[2]} alt={lm[1]} onClick={() => { window.open(lm[2], "_blank", "noopener,noreferrer"); }} /></span>);
        else if (kind === "video") out.push(<video key={key} controls preload="metadata" src={lm[2]} className="w-full max-w-[420px] max-h-64 rounded-md my-1 block" onDoubleClick={(e) => e.stopPropagation()} />);
        else out.push(<a key={key} href={lm[2]} target="_blank" rel="noreferrer noopener" className="md-link" onClick={(e) => e.stopPropagation()}>{renderInline(lm[1], mentionNames, key)}</a>);
      } else if (mm[5]) {
        let url = full;
        while (url.length > 0 && /[.,!?;:]/.test(url.slice(-1))) url = url.slice(0, -1);
        while (url.endsWith(")") && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0)) url = url.slice(0, -1);
        const href = url.startsWith("www.") ? `https://${url}` : url;
        const kind = mediaKind(href);
        if (kind === "image") out.push(<span key={key} className="block my-1"><LazyImage src={href} alt={url} onClick={() => { window.open(href, "_blank", "noopener,noreferrer"); }} /></span>);
        else if (kind === "video") out.push(<video key={key} controls preload="metadata" src={href} className="w-full max-w-[420px] max-h-64 rounded-md my-1 block" onDoubleClick={(e) => e.stopPropagation()} />);
        else out.push(<a key={key} href={href} target="_blank" rel="noreferrer noopener" className="md-link" onClick={(e) => e.stopPropagation()}>{url}</a>);
        last = mm.index + url.length;
        continue;
      }
      else if (mm[6]) out.push(<strong key={key}>{renderInline(full.slice(2, -2), mentionNames, key)}</strong>);
      else if (mm[7]) out.push(<s key={key}>{renderInline(full.slice(2, -2), mentionNames, key)}</s>);
      else if (mm[8] || mm[9]) out.push(<em key={key}>{renderInline(full.slice(1, -1), mentionNames, key)}</em>);
      else if (mm[10]) out.push(<span key={key} className="mention">{full}</span>);
      last = mm.index + full.length;
    }
    if (last < text.length) out.push(text.slice(last));
    if (MD_CACHE.size > 500) MD_CACHE.clear();
    MD_CACHE.set(inlineCacheKey, out);
    return out;
  }

  function renderMarkdown(m: Msg): ReactNode[] {
    const mentionNames = [...new Set((m.mentions ?? []).map((u) => nameOf(u)).filter(Boolean))];
    const mdCacheKey = `m:${mentionNames.join("\u0000")}:${m.body}`;
    const cachedMd = MD_CACHE.get(mdCacheKey);
    if (cachedMd) return cachedMd;
    const blocks: ReactNode[] = [];
    let key = 0;
    const segments: { code: boolean; text: string; lang?: string }[] = [];
    let scan = 0;
    while (scan < m.body.length) {
      const start = m.body.indexOf("```", scan);
      if (start === -1) { segments.push({ code: false, text: m.body.slice(scan) }); break; }
      const close = m.body.indexOf("```", start + 3);
      if (close === -1) { segments.push({ code: false, text: m.body.slice(scan) }); break; }
      if (start > scan) segments.push({ code: false, text: m.body.slice(scan, start) });
      const inner = m.body.slice(start + 3, close);
      let lang = "";
      let content = inner;
      const nl = inner.indexOf("\n");
      if (nl !== -1) {
        const firstLine = inner.slice(0, nl).trim();
        if (/^[\w+#.-]*$/.test(firstLine)) { lang = firstLine; content = inner.slice(nl + 1); }
      }
      content = content.replace(/^\n/, "").replace(/\n$/, "");
      segments.push({ code: true, text: content, lang });
      scan = close + 3;
    }
    for (const seg of segments) {
      if (seg.code) {
        const bk = key++;
        if (seg.lang) {
          blocks.push(
            <div key={`b${bk}`} className="md-codeblock">
              <div className="md-codeblock-head"><span>{seg.lang}</span><button className="md-copy" onClick={() => { void copyText(seg.text, "Copied"); }}>Copy</button></div>
              <pre className="md-pre"><code>{seg.text}</code></pre>
            </div>
          );
        } else {
          blocks.push(<pre key={`b${bk}`} className="md-pre"><code>{seg.text}</code></pre>);
        }
        continue;
      }
      const lines = seg.text.split("\n");
      let para: string[] = [];
      const flushPara = () => {
        if (!para.length) return;
        const t = para.join("\n");
        const bk = key++;
        blocks.push(<p key={`b${bk}`} className="m-0 whitespace-pre-wrap">{renderInline(t, mentionNames, `b${bk}`)}</p>);
        para = [];
      };
      let i = 0;
      while (i < lines.length) {
        const line = lines[i];
        const heading = line.match(/^(#{1,6})\s+(.*)$/);
        const quote = line.match(/^>\s?(.*)$/);
        const ul = line.match(/^\s*[-*+]\s+(.*)$/);
        const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
        if (!line.trim()) { flushPara(); i++; continue; }
        if (heading) {
          flushPara();
          const lvl = Math.min(3, heading[1].length);
          const cls = lvl === 1 ? "text-[19px]" : lvl === 2 ? "text-[17px]" : "text-[15.5px]";
          const bk = key++;
          blocks.push(<p key={`b${bk}`} role="heading" aria-level={2} className={`m-0 font-display font-semibold ${cls} mt-1`}>{renderInline(heading[2].replace(/\s+#+\s*$/, ""), mentionNames, `h${bk}`)}</p>);
          i++;
          continue;
        }
        if (line.match(/^-#\s+(.*)$/)) {
          flushPara();
          const sub = line.match(/^-#\s+(.*)$/)![1];
          const bk = key++;
          blocks.push(<p key={`b${bk}`} className="m-0 text-[13px] text-[#8a8a8a] my-0.5">{renderInline(sub, mentionNames, `s${bk}`)}</p>);
          i++;
          continue;
        }
        if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
          flushPara();
          blocks.push(<hr key={`b${key++}`} className="md-hr" />);
          i++;
          continue;
        }
        if (quote) {
          flushPara();
          const qlines: string[] = [];
          while (i < lines.length) { const qm = lines[i].match(/^>\s?(.*)$/); if (!qm) break; qlines.push(qm[1]); i++; }
          const bk = key++;
          blocks.push(<div key={`b${bk}`} className="border-l-2 pl-2.5 my-1 opacity-90" style={{ borderColor: "var(--accent)" }}>{qlines.map((ql, qi) => (<span key={qi}>{renderInline(ql, mentionNames, `q${bk}-${qi}`)}{qi < qlines.length - 1 ? <br /> : null}</span>))}</div>);
          continue;
        }
        if (ul || ol) {
          flushPara();
          const items: string[] = [];
          const re = ul ? /^\s*[-*+]\s+(.*)$/ : /^\s*\d+[.)]\s+(.*)$/;
          while (i < lines.length) { const im = lines[i].match(re); if (!im) break; items.push(im[1]); i++; }
          const bk = key++;
          const inner = items.map((it, ii) => {
            const tm = it.match(/^\[( |x|X)\]\s+(.*)$/);
            if (tm) {
              const done = tm[1].toLowerCase() === "x";
              return (<li key={ii} className={done ? "opacity-60 line-through" : undefined}><span aria-hidden="true">{done ? "☑" : "☐"}</span> {renderInline(tm[2], mentionNames, `l${bk}-${ii}`)}</li>);
            }
            return (<li key={ii}>{renderInline(it, mentionNames, `l${bk}-${ii}`)}</li>);
          });
          blocks.push(ul ? (<ul key={`b${bk}`} className="list-disc pl-5 my-1 m-0">{inner}</ul>) : (<ol key={`b${bk}`} className="list-decimal pl-5 my-1 m-0">{inner}</ol>));
          continue;
        }
        para.push(line);
        i++;
      }
      flushPara();
    }
    if (MD_CACHE.size > 500) MD_CACHE.clear();
    MD_CACHE.set(mdCacheKey, blocks);
    return blocks;
  }

  function renderMsg(conv: string, m: Msg, grouped = false, fresh = false) {
    const own = m.dir === "out";
    const shapeCls = bubbleShape === "sharp" ? "rounded-none" : bubbleShape === "pill" ? "rounded-3xl" : "rounded-md";
    const cornerCls = bubbleShape === "rounded" ? " rounded-br-md" : "";
    if (m.deleted) {
      if (chatLayout === "oneway") {
        return (<div className="px-2 py-0.5"><p className="m-0 text-sm italic text-[#8a8a8a]">This message was deleted</p></div>);
      }
      return (
        <div className={`max-w-[68%] px-3.5 py-2 ${shapeCls} ${own ? "self-end bg-[#3d3d3d]/60" + cornerCls : "self-start bg-[#262626]"}`}>
          <p className="m-0 text-sm italic text-[#8a8a8a]">This message was deleted</p>
        </div>
      );
    }
    const hoverBar = (side: string) => (
      <div className={`absolute -top-3.5 ${side} hidden group-hover/msg:flex group-focus-within/msg:flex items-center gap-0.5 bg-[#262626] rounded-md px-1.5 py-1 shadow-xl z-20`}>
        <button className="icon-btn !w-9 !h-9" title="React" aria-label="React" onClick={() => setReactFor(reactFor === m.id ? null : m.id)}><FiSmile size={15} /></button>
        <button className="icon-btn !w-9 !h-9" title="Reply" aria-label="Reply" onClick={() => { setReplyMsg(m); setEditMsg(null); composerRef.current?.focus(); }}><FiCornerUpLeft size={15} /></button>
        <button className="icon-btn !w-9 !h-9" title="Forward" aria-label="Forward" onClick={() => { setForwardSrc({ conv, id: m.id }); setModal("forward"); }}><FiShare2 size={15} /></button>
        <button className="icon-btn !w-9 !h-9" title="Copy" aria-label="Copy" onClick={() => { void copyText(m.body, "Copied"); }}><FiCopy size={15} /></button>
        <button className="icon-btn !w-9 !h-9" title={m.starred ? "Unstar message" : "Star message"} aria-label={m.starred ? "Unstar message" : "Star message"} style={m.starred ? { color: "var(--accent)" } : undefined} onClick={() => void act(async () => { await call("set_starred", { conv, msgId: m.id, starred: !m.starred }); })}>★</button>
        {own && <button className="icon-btn !w-9 !h-9" title="Edit" aria-label="Edit" onClick={() => { setEditMsg(m); setReplyMsg(null); setComposer(m.body); }}><FiEdit2 size={15} /></button>}
        {own && (deleteArmId === m.id ? (
          <button className="btn !py-1 !px-2 !text-xs !bg-[#5c2323] !text-[#ffb4a8] h-9" title="Tap again to delete for everyone" onClick={() => { setDeleteArmId(null); void act(async () => { await call("send_delete_msg", { conv, targetId: m.id }); }, "Message deleted"); }}>Delete?</button>
        ) : (
          <button className="icon-btn !w-9 !h-9 hover:!text-red-300" title="Delete" aria-label="Delete" onClick={() => { setDeleteArmId(m.id); showToast("Tap Delete again to delete for everyone"); }}>{/* delete icon via trash */}<FiTrash2 size={15} /></button>
        ))}
      </div>
    );
    const reactPop = (side: string) => (reactFor === m.id ? (
      <div className={`absolute -top-11 ${side} flex flex-wrap max-w-[260px] gap-1 bg-[#262626] rounded-md px-2 py-1.5 shadow-2xl z-30`}>
        {REACTIONS.map((em) => (
          <button key={em} className="text-xl rounded px-0.5 hover:bg-white/10 transition-colors" disabled={reactionBusy} onClick={() => void toggleReaction(conv, m, em)}>{em}</button>
        ))}
        <button title="More reactions" aria-label="More reactions" className="text-lg rounded px-1 hover:bg-white/10 transition-colors text-[#a3a3a3]" onClick={() => { setReactTarget({ conv, id: m.id }); setReactFor(null); setShowEmoji(true); setShowGif(false); }}><FiPlus size={17} /></button>
      </div>
    ) : null);
    const fwdLabel = m.forward_from ? <span className="block text-xs font-semibold text-[#d4d4d4] mb-0.5">Forwarded from {nameOf(m.forward_from)}</span> : null;
    const replyQuote = m.reply_body ? (
      <button type="button" className="block w-full text-left border-l-2 border-[#d4d4d4] pl-2 mb-1.5 opacity-90 hover:opacity-100 cursor-pointer" title="Jump to original message" onClick={(e) => { e.stopPropagation(); if (m.reply_to) flashToMessage(conv, m.reply_to); }}>
        <span className="block text-xs font-semibold text-[#d4d4d4]">{nameOf(m.reply_from)}</span>
        <span className="block text-[13px] text-[#a3a3a3] truncate">{m.reply_body}</span>
      </button>
    ) : null;
    const fileBlock = m.file ? (
      <div className="mb-1.5">
        {m.file.mime.startsWith("image/") ? (
          <LazyImage src={dataUrl(m.file.mime, m.file.data_b64)} alt={m.file.name} onClick={() => setLightbox({ src: dataUrl(m.file!.mime, m.file!.data_b64), name: m.file!.name, size: m.file!.size, conv, msgId: m.id })} />
        ) : m.file.mime.startsWith("audio/") ? (
          <audio controls preload="metadata" src={dataUrl(m.file.mime, m.file.data_b64)} className="w-full max-w-[280px]" />
        ) : (
          <button className="flex items-center gap-3 w-full text-left bg-white/[0.07] hover:bg-white/[0.12] rounded-md px-3 py-2.5 transition-colors" onClick={() => void act(async () => { await call("download_attachment", { conv, msgId: m.id }); }, "Saved to Downloads")}>
            <span className="w-10 h-10 rounded-md bg-[#e5e5e5] flex items-center justify-center shrink-0"><FiFileText size={18} /></span>
            <span className="flex flex-col min-w-0 flex-1">
              <strong className="text-sm truncate">{m.file.name}</strong>
              <span className="text-xs text-[#a3a3a3]">{fmtBytes(m.file.size)}</span>
            </span>
            <FiDownload size={17} className="text-[#d4d4d4] shrink-0" />
          </button>
        )}
      </div>
    ) : null;
    const bodyP = m.body ? <div className="text-[15px] leading-relaxed break-words">{renderMarkdown(m)}</div> : null;
    const tickGlyph = m.read ? <span className="text-[#3dd68c] font-semibold tracking-[-3px]" role="img" aria-label="Read" title="Read">✓✓</span> : m.delivered ? <span className="font-semibold tracking-[-3px]" role="img" aria-label="Delivered" title="Delivered">✓✓</span> : m.sent ? <span className="font-semibold" role="img" aria-label="Sent" title="Sent">✓</span> : <span role="img" aria-label="Queued" title="Queued">Queued</span>;
    const ticks = own && showStatus ? ((m.read_by?.length ?? 0) > 0 ? (
      <button className="flex items-center gap-1 font-semibold cursor-pointer" title="Seen by" aria-label={`Seen by ${m.read_by!.length} people`} onClick={(e) => { e.stopPropagation(); setSeenByFor(seenByFor === m.id ? null : m.id); }}>{tickGlyph}<span className="text-[11px]">{m.read_by!.length}</span></button>
    ) : tickGlyph) : null;
    const seenByPop = seenByFor === m.id && m.read_by?.length ? (
      <div className={`absolute z-30 top-full mt-1 w-52 bg-[#262626] rounded-md shadow-2xl ring-1 ring-white/10 p-2 flex flex-col gap-0.5 fade-in ${own ? "right-0" : "left-0"}`}>
        <p className="text-[11px] font-semibold text-[#8a8a8a] m-0 px-1 pb-1">Seen by</p>
        {m.read_by!.map((u) => (
          <button type="button" key={u} className="flex items-center gap-2 px-1 py-1 rounded hover:bg-white/[0.05] cursor-pointer min-w-0 w-full text-left" onClick={() => { setSeenByFor(null); setProfileUser(u); setModal("profile"); }}>
            <Avatar name={nameOf(u)} userid={u} size={26} picB64={picFor(u)} />
            <span className="text-sm font-medium truncate">{nameOf(u)}</span>
          </button>
        ))}
      </div>
    ) : null;
    if (chatLayout === "oneway") {
      const senderId = own ? (snap?.userid ?? "") : (m.from_userid ?? "");
      return (
        <div tabIndex={0} className={`group/msg ${fresh ? "msg-in " : ""}relative flex gap-3 w-full px-2 rounded-md hover:bg-white/[0.03] ${grouped ? "py-0.5" : "pt-2 pb-0.5 mt-1.5"}${m.pending ? " opacity-60" : ""}`} onDoubleClick={(e) => { e.preventDefault(); void toggleReaction(conv, m, "❤️"); }} onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, kind: "msg", conv, msg: m }); }}>
          <div className="w-10 shrink-0 flex flex-col items-end gap-1">
            {grouped ? <span className="w-10 h-10" /> : <Avatar name={nameOf(senderId)} userid={senderId} size={40} picB64={picFor(senderId)} />}
            {own && ticks && <span className="flex justify-end w-full pr-0.5 opacity-40 text-[11px] leading-none">{ticks}</span>}
          </div>
          <div className="min-w-0 flex-1">
            {!grouped && (
              <span className="flex items-baseline flex-wrap gap-x-2">
                <strong className="text-[15px] font-semibold">{own ? (snap?.display_name || "You") : nameOf(m.from_userid)}</strong>
                <span className="text-[11px] text-[#8a8a8a]" title={new Date(m.ts).toLocaleString()}>{fmtTime(m.ts)}</span>
                {m.starred && <span className="text-[11px]" style={{ color: "var(--accent)" }} title="Starred">★</span>}
                {m.edited && <span className="text-[11px] text-[#8a8a8a]">edited</span>}
              </span>
            )}
            {fwdLabel}
            {replyQuote}
            {m.file && <div className="max-w-[560px]">{fileBlock}</div>}
            {bodyP}
            {reactionChips(conv, m, true)}
          </div>
          {seenByPop}
          {hoverBar("right-2")}
          {reactPop("right-0")}
        </div>
      );
    }
    return (
      <div tabIndex={0} className={`group/msg ${fresh ? "msg-in " : ""}relative max-w-[68%] ${own ? "self-end" : "self-start"}`} onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, kind: "msg", conv, msg: m }); }}>
        <div className={`px-3.5 py-2 bubble-pad shadow-sm ${own ? "own-bubble " + shapeCls + cornerCls : "bg-[#262626] " + shapeCls + (bubbleShape === "rounded" ? " rounded-bl-md" : "")}${m.pending ? " opacity-60" : ""}`} onDoubleClick={(e) => { e.preventDefault(); void toggleReaction(conv, m, "❤️"); }}>
          {fwdLabel}
          {replyQuote}
          {selGroup && !own && <span className="block text-xs font-semibold text-[#d4d4d4] mb-0.5">{nameOf(m.from_userid)}</span>}
          {fileBlock}
          {bodyP}
          <span className={`flex items-center justify-end gap-1 text-[11px] mt-1 ${own ? "text-white/60" : "text-[#8a8a8a]"}`}>
            {m.starred && <span title="Starred" style={{ color: "var(--accent)" }}>★</span>}
            {m.edited && <span>edited</span>}
            <span title={new Date(m.ts).toLocaleString()}>{fmtTime(m.ts)}</span>
            {ticks}
          </span>
          {reactionChips(conv, m)}
        </div>
        {seenByPop}
        {hoverBar(own ? "right-2" : "left-2")}
        {reactPop(own ? "right-0" : "left-0")}
      </div>
    );
  }

  const ctxEntry = entries.find((e) => e.conv === ctxMenu?.conv);
  const infoGroup = infoConv.startsWith("group:") ? groups.find((g) => g.group_id === infoConv.slice(6)) : undefined;
  const infoContact = contacts.find((c) => c.userid === infoConv);
  const memberCandidates = infoGroup ? contacts.filter((c) => !infoGroup.members.includes(c.userid)) : [];
  const profileContact = profileUser ? contacts.find((c) => c.userid === profileUser) : undefined;
  const profileReq = profileUser ? (snap.friend_requests ?? []).find((r) => r.userid === profileUser) : undefined;
  const profileDetail = profileUser ? groups.flatMap((g) => g.members_detail ?? []).find((m) => m.userid === profileUser) : undefined;
  const profileGroups = profileUser ? groups.filter((g) => g.members.includes(profileUser)) : [];
  const profileName = profileUser ? (profileContact?.name || profileReq?.name || nameOf(profileUser)) : "";
  const profileRecipKey = profileContact?.recipient_key_id ?? profileReq?.recipient_key_id ?? profileDetail?.recipient_key_id;
  const profileSenderKey = profileContact?.sender_key_id ?? profileReq?.sender_key_id ?? profileDetail?.sender_key_id;

  return (
    <div className={`h-screen w-screen bg-[#1a1a1a] flex flex-col overflow-hidden ${densityCompact ? "compact-ui" : ""} ${resolvedTheme === "light" ? "theme-light" : resolvedTheme === "amoled" ? "theme-amoled" : ""} theme-trans ${lowEnd ? "low-end" : ""}`}
      style={{ backgroundImage: bgImage ? `linear-gradient(rgba(0,0,0,0.45), rgba(0,0,0,0.45)), url(${bgImage})` : undefined, backgroundSize: "cover", backgroundPosition: "center" }}
      onDragEnter={(e) => { e.preventDefault(); dragCounter.current++; if (selectedRef.current) setDragOver(true); }}
      onDragLeave={() => { dragCounter.current = Math.max(0, dragCounter.current - 1); if (dragCounter.current === 0) setDragOver(false); }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); dragCounter.current = 0; setDragOver(false); if (!selectedRef.current) { showToast("Open a chat first to attach files"); return; } void addFiles(e.dataTransfer.files); }}
    >
      <WindowChrome />
      <div className="flex flex-1 min-h-0">
      <aside style={{ width: sidebarWidth }} className="roat-sidebar shrink-0 bg-[#1a1a1a] flex flex-col min-h-0 relative">
        <div title="Drag or use arrow keys to resize sidebar (double-click to reset)" tabIndex={0} role="separator" aria-orientation="vertical" aria-label="Resize sidebar" aria-valuemin={72} aria-valuemax={520} aria-valuenow={sidebarWidth} onKeyDown={(e) => { const step = e.shiftKey ? 48 : 16; let next: number | null = null; if (e.key === "ArrowLeft") next = Math.max(72, sidebarWidthRef.current - step); else if (e.key === "ArrowRight") next = Math.min(520, sidebarWidthRef.current + step); else if (e.key === "Home") next = 72; else if (e.key === "End") next = 520; if (next !== null) { e.preventDefault(); sidebarWidthRef.current = next; setSidebarWidth(next); try { localStorage.setItem("roat_sidebar_width", String(next)); } catch { /* ignore */ } } }} onPointerDown={beginSidebarDrag} onDoubleClick={() => { setSidebarWidth(340); sidebarWidthRef.current = 340; try { localStorage.setItem("roat_sidebar_width", "340"); } catch {} }} className="absolute right-0 top-0 h-full w-[7px] cursor-col-resize z-30 hover:bg-white/10 active:bg-white/20" />
        {sidebarCollapsed ? (
          <div className="flex flex-col items-center gap-1.5 px-2 pt-3">
            <img src="/logo.png" alt="roat logo" title="roat" className="w-10 h-10 rounded-md select-none mb-1" />
            <button className="icon-btn" title="Add person" aria-label="Add person" onClick={() => setModal("add")}><FiUserPlus size={18} /></button>
            <button className="icon-btn" title="Create group" aria-label="Create group" onClick={() => setModal("group")}><FiUsers size={17} /></button>
            <button className="icon-btn" title="Join by invite" aria-label="Join by invite" onClick={() => { setInviteText(""); setInvitePreview(null); setModal("invite"); }}><FiPlus size={18} /></button>
            <button className="icon-btn" title="Refresh mailbox" aria-label="Refresh mailbox" onClick={() => void act(async () => { await call("poll_now"); }, "Mailbox checked")}><FiRefreshCw size={16} /></button>
            <button className="icon-btn" title="Settings" aria-label="Settings" onClick={() => setModal("settings")}><FiSettings size={19} /></button>
            {mainEntries.slice(0, 14).map((e) => (
              <button key={e.conv} title={e.title} aria-label={e.title} className="relative rounded-md hover:opacity-80 transition-opacity" onClick={() => void openConv(e.conv)}>
                <Avatar userid={e.avatarId} size={40} picB64={picFor(e.avatarId)} />
                {e.unread > 0 && <span className="badge-accent absolute -bottom-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold flex items-center justify-center">{e.unread > 99 ? "99+" : e.unread}</span>}
              </button>
            ))}
            {racksSorted.slice(0, 8).map((rack) => (
              <button key={rack.rack_id} title={rack.name} aria-label={rack.name} className="relative rounded-md hover:opacity-80 transition-opacity" onClick={() => openRackInfo(rack.rack_id)}>
                <Avatar userid={rack.rack_id} size={40} picB64={rack.pic_b64} />
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 px-3.5 pt-3">
            <img src="/logo.png" alt="roat logo" className="w-9 h-9 rounded-md select-none shrink-0" />
            {sidebarWidth < 240 ? (
              <>
                <span className="font-display font-semibold text-[19px] flex-1 min-w-0 truncate">roat</span>
                <div className="relative shrink-0">
                  <button className="icon-btn" title="More actions" aria-label="More actions" onClick={() => setShowTopMenu((v) => !v)}><FiMoreHorizontal size={18} /></button>
                  {showTopMenu && (
                    <>
                      <div aria-hidden="true" className="fixed inset-0 z-30" onClick={() => setShowTopMenu(false)} />
                      <div className="absolute right-0 top-11 z-40 w-48 bg-[#242424] rounded-md shadow-2xl ring-1 ring-white/10 p-1.5 flex flex-col">
                        <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setShowTopMenu(false); setModal("add"); }}><FiUserPlus size={15} /> Add person</button>
                        <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setShowTopMenu(false); setModal("group"); }}><FiUsers size={15} /> Create group</button>
                        <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setShowTopMenu(false); setInviteText(""); setInvitePreview(null); setModal("invite"); }}><FiPlus size={15} /> Join by invite</button>
                        <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setShowTopMenu(false); void act(async () => { await call("poll_now"); }, "Mailbox checked"); }}><FiRefreshCw size={15} /> Refresh mailbox</button>
                      </div>
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                <span className="font-display font-semibold text-[19px] flex-1">roat</span>
                <button className="icon-btn" title="Add person" aria-label="Add person" onClick={() => setModal("add")}><FiUserPlus size={18} /></button>
                <button className="icon-btn" title="Create group" aria-label="Create group" onClick={() => setModal("group")}><FiUsers size={17} /></button>
                <button className="icon-btn" title="Join by invite" aria-label="Join by invite" onClick={() => { setInviteText(""); setInvitePreview(null); setModal("invite"); }}><FiPlus size={18} /></button>
                <button className="icon-btn" title="Refresh mailbox" aria-label="Refresh mailbox" onClick={() => void act(async () => { await call("poll_now"); }, "Mailbox checked")}><FiRefreshCw size={16} /></button>
              </>
            )}
            <button className="icon-btn" title="Settings" aria-label="Settings" onClick={() => setModal("settings")}><FiSettings size={19} /></button>
          </div>
        )}
        {!sidebarCollapsed && (
        <div className="flex items-center gap-2 px-3.5 pb-2 pt-2.5">
          <div className="relative flex-1">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#a3a3a3] pointer-events-none"><FiSearch size={16} /></span>
            <input aria-label="Search chats" className="field !bg-[#262626] !rounded-md" style={{ paddingLeft: 38, paddingTop: 8, paddingBottom: 8 }} placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        )}
        {!sidebarCollapsed && (
          <div className="flex gap-1.5 px-3.5 pb-2 fade-in">
            {([["all", "All"], ["unread", "Unread"], ["groups", "Groups"]] as const).map(([v, l]) => (
              <button key={v} onClick={() => setChatFilter(v)} className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${chatFilter === v ? "badge-accent" : "bg-white/[0.06] text-[#8a8a8a] hover:text-white"}`}>{l}{v === "unread" && unreadTotal > 0 ? ` ${unreadTotal}` : ""}</button>
            ))}
            {unreadTotal > 0 && <button className="ml-auto px-2.5 py-1 rounded-full text-xs font-semibold bg-white/[0.06] text-[#8a8a8a] hover:text-white transition-colors" title="Mark all chats as read" onClick={() => void markAllRead()}>Mark all read</button>}
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-2 pb-2 flex flex-col gap-0.5 min-h-0">
          {!sidebarCollapsed && racks.length > 0 && (
            <>
              <div className="flex items-center gap-2 px-3 pt-2 pb-1">
                <span className="text-[11px] font-semibold text-[#a3a3a3] flex-1">Servers</span>
                <button className="icon-btn !w-8 !h-8" title="New server" aria-label="New server" onClick={() => { setRackName(""); setRackMembers([]); setRackGroupsSel([]); setModal("rack"); }}><FiPlus size={15} /></button>
              </div>
              {racksSorted.map((rack) => {
                const expanded = expandedRacks[rack.rack_id] !== false;
                const rUnread = rack.groups.reduce((n, rg) => n + unreadOf(`group:${rg.group_id}`), 0);
                return (
                  <div key={rack.rack_id} className="flex flex-col">
                    <div className="flex items-center gap-1 px-3 py-1.5 rounded-md hover:bg-white/[0.04]">
                      <button className="flex items-center gap-2.5 flex-1 min-w-0 text-left" onClick={() => { const dg = rack.groups.find((g) => g.group_id === rack.default_group_id); const knownD = dg ? groups.find((g) => g.group_id === dg.group_id) : undefined; if (rack.accepted && dg && knownD?.members.includes(snap.userid ?? "")) void openConv(`group:${dg.group_id}`); else setExpandedRacks((p) => ({ ...p, [rack.rack_id]: !(p[rack.rack_id] !== false) })); }}>
                        <Avatar userid={rack.rack_id} size={32} picB64={rack.pic_b64} />
                        <span className="text-sm font-semibold truncate flex-1">{rack.name}{!rack.accepted ? <span className="text-[11px] text-[#8a8a8a] font-medium"> · invite</span> : ""}</span>
                        {rUnread > 0 && <span className="badge-pop badge-accent min-w-5 h-5 px-1.5 rounded text-[11px] font-semibold flex items-center justify-center shrink-0">{rUnread}</span>}
                        <span className="text-[#a3a3a3] text-xs shrink-0">{expanded ? "▾" : "▸"}</span>
                      </button>
                      {!rack.accepted && rack.members.includes(snap.userid ?? "") && (
                        <button className="btn-primary !py-0.5 !px-2.5 !text-[11px] shrink-0" disabled={busy} onClick={() => void act(async () => { await call("accept_rack", { rackId: rack.rack_id }); }, "Joined server")}>Join</button>
                      )}
                      <button className="icon-btn !w-8 !h-8 shrink-0" title="Server info" aria-label="Server info" onClick={() => openRackInfo(rack.rack_id)}><FiInfo size={15} /></button>
                    </div>
                    {expanded && rack.groups.map((rg, gi) => {
                      const known = groups.find((g) => g.group_id === rg.group_id);
                      const isMember = !!known && known.members.includes(snap.userid ?? "");
                      const gu = unreadOf(`group:${rg.group_id}`);
                      const prevCat = gi > 0 ? rack.groups[gi - 1].category : undefined;
                      return (
                        <div key={rg.group_id}>
                          {rg.category && rg.category !== prevCat && <div className="pl-[52px] pr-3 pt-2 pb-0.5 text-[11px] font-semibold text-[#8a8a8a]">{rg.category}</div>}
                          <button onClick={() => { if (isMember) void openConv(`group:${rg.group_id}`); else showToast("You're not a member of this channel"); }} className={`flex items-center gap-2.5 pl-[52px] pr-3 py-1.5 rounded-md text-left w-full transition-colors ${selected === `group:${rg.group_id}` ? "bg-[#3d3d3d]" : "hover:bg-white/[0.04]"} ${isMember ? "" : "opacity-50"}`}>
                            <Avatar userid={rg.group_id} size={28} />
                            <span className="text-sm font-medium truncate flex-1">{known?.name ?? rg.name}</span>
                            {!isMember && <FiLock size={13} className="text-[#a3a3a3] shrink-0" />}
                            {gu > 0 && <span className="badge-accent min-w-5 h-5 px-1.5 rounded text-[11px] font-semibold flex items-center justify-center shrink-0">{gu}</span>}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </>
          )}
          {(snap.friend_requests?.length ?? 0) > 0 && (
            <>
              <button className={`flex items-center gap-3 px-3 py-2.5 rounded-md hover:bg-[#222222] text-left w-full ${sidebarCollapsed ? "justify-center px-2" : ""}`} onClick={() => { if (sidebarCollapsed) { setSidebarWidth(340); sidebarWidthRef.current = 340; try { localStorage.setItem("roat_sidebar_width", "340"); } catch {} setShowRequests(true); } else setShowRequests((v) => !v); }}>
                <span className="relative w-[46px] h-[46px] rounded-md bg-[#262626] flex items-center justify-center text-[#8a8a8a] shrink-0"><FiUserPlus size={19} />{sidebarCollapsed && <span className="absolute -bottom-1 -right-1 min-w-5 h-5 px-1 rounded bg-[#3dd68c] text-black text-[11px] font-semibold flex items-center justify-center ring-2 ring-[#1a1a1a]">{snap.friend_requests!.length}</span>}</span>
                {!sidebarCollapsed && (<>
                <span className="flex-1 text-[15px] font-medium">Friend requests</span>
                <span className="min-w-5 h-5 px-1.5 rounded bg-[#3dd68c] text-black text-[11px] font-semibold flex items-center justify-center">{snap.friend_requests!.length}</span>
                </>)}
              </button>
              {showRequests && !sidebarCollapsed && (snap.friend_requests ?? []).map((r) => (
                <div key={r.userid} className="px-3 py-2.5 rounded-md bg-white/[0.03] flex flex-col gap-2 mb-1">
                  <button className="flex items-center gap-3 text-left w-full min-w-0" onClick={() => { setProfileUser(r.userid); setModal("profile"); }}>
                    <Avatar name={r.name || shortId(r.userid)} userid={r.userid} size={40} picB64={r.pic_b64} />
                    <span className="flex flex-col min-w-0 flex-1">
                      <strong className="text-sm font-semibold truncate">{r.name || shortId(r.userid)}</strong>
                      <span className="text-[11px] text-[#8a8a8a]">{fmtListTime(r.ts)} · wants to connect</span>
                    </span>
                  </button>
                  <div className="flex gap-2">
                    <button className="btn-primary flex-1 !py-1.5 !text-sm justify-center" disabled={busy} onClick={() => void act(async () => { await call("accept_friend_request", { userid: r.userid }); }, "Friend added")}>Accept</button>
                    <button className="btn flex-1 justify-center !py-1.5 !text-sm" disabled={busy} onClick={() => void act(async () => { await call("decline_friend_request", { userid: r.userid }); })}>Decline</button>
                  </div>
                </div>
              ))}
            </>
          )}
          {archivedEntries.length > 0 && (
            <>
              <button className={`flex items-center gap-3 px-3 py-2.5 rounded-md hover:bg-[#222222] text-left w-full ${sidebarCollapsed ? "justify-center px-2" : ""}`} onClick={() => setShowArchived((v) => !v)}>
                <span className="w-[46px] h-[46px] rounded-md bg-[#262626] flex items-center justify-center text-[#8a8a8a] shrink-0"><FiArchive size={19} /></span>
                {!sidebarCollapsed && (<>
                <span className="flex-1 text-[15px] font-medium">Archived chats</span>
                <span className="min-w-5 h-5 px-1.5 rounded bg-[#262626] text-[#a3a3a3] text-[11px] font-semibold flex items-center justify-center">{archivedEntries.length}</span>
                </>)}
              </button>
              {showArchived && archivedEntries.map(renderEntry)}
            </>
          )}
          {starredMsgs.length > 0 && (
            <>
              <button className={`flex items-center gap-3 px-3 py-2.5 rounded-md hover:bg-[#222222] text-left w-full ${sidebarCollapsed ? "justify-center px-2" : ""}`} onClick={() => setShowStarred((v) => !v)}>
                <span className="w-[46px] h-[46px] rounded-md bg-[#262626] flex items-center justify-center shrink-0" style={{ color: "var(--accent)" }}>★</span>
                {!sidebarCollapsed && (<>
                <span className="flex-1 text-[15px] font-medium">Starred messages</span>
                <span className="min-w-5 h-5 px-1.5 rounded bg-[#262626] text-[#a3a3a3] text-[11px] font-semibold flex items-center justify-center">{starredMsgs.length}</span>
                </>)}
              </button>
              {showStarred && starredMsgs.map(({ conv, m }) => (
                <button key={`${conv}:${m.id}`} className="flex items-center gap-3 px-3 py-2 rounded-md hover:bg-white/[0.04] text-left w-full" onClick={() => flashToMessage(conv, m.id)}>
                  <span className="w-[46px] shrink-0 text-center" style={{ color: "var(--accent)" }}>★</span>
                  <span className="flex flex-col min-w-0 flex-1">
                    <span className="text-sm font-semibold truncate">{conv.startsWith("group:") ? (groups.find((g) => `group:${g.group_id}` === conv)?.name ?? "Channel") : nameOf(conv)}</span>
                    <span className="text-[13px] text-[#8a8a8a] truncate">{m.deleted ? "Deleted message" : m.body || m.file?.name || "Attachment"}</span>
                  </span>
                  <span className="text-[11px] text-[#8a8a8a] shrink-0">{fmtListTime(m.ts)}</span>
                </button>
              ))}
            </>
          )}
          {mainEntries.map(renderEntry)}
          {mainEntries.length === 0 && archivedEntries.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-10 px-6 text-center">
              <Rings small />
              <p className="text-[#8a8a8a] text-sm m-0">{chatFilter !== "all" || q ? "No chats match this filter." : <>No chats yet.<br />Add a person with their contact card to start.</>}</p>
            </div>
          )}
        </div>

        {sidebarCollapsed ? (
          <div className="flex justify-center px-2 py-2.5">
            <Avatar name={snap.display_name || "You"} userid={snap.userid ?? "you"} size={36} picB64={snap.profile_pic_b64} />
          </div>
        ) : (
          <div className="flex items-center gap-2 px-3.5 py-2.5">
            <Avatar name={snap.display_name || "You"} userid={snap.userid ?? "you"} size={32} picB64={snap.profile_pic_b64} />
            <div className="flex flex-col min-w-0 flex-1">
              <span className="text-[13px] font-semibold leading-tight truncate">{snap.display_name || "You"}</span>
              <button type="button" className="text-left text-[11px] text-[#a3a3a3] truncate hover:text-white transition-colors" title={nodeCount === 0 ? "Open Settings > Network to add a relay" : "Network settings"} onClick={() => openSettings("network")}>{nodeCount > 0 ? `${nodeCount} relay${nodeCount > 1 ? "s" : ""} configured` : "No relay configured — tap to add one"}{snap.outbox_len ? ` - ${snap.outbox_len} queued` : ""}</button>
            </div>
            <button className="icon-btn" title="Share my card" aria-label="Share my card" onClick={() => void act(async () => { setCardText(await call<string>("export_card")); setModal("card"); })}><FiCopy size={16} /></button>
          </div>
        )}

      </aside>

      <main className={`flex-1 min-w-0 flex flex-col relative ${bgImage ? "" : "bg-[#111111]"}`}>
        {selected ? (
          <>
            <header className="flex items-center gap-3 px-4 py-2.5 bg-[#1a1a1a] relative z-20">
              <button className="flex items-center gap-3 text-left min-w-0 flex-1" onClick={() => { setInfoConv(selected); setShowInfoPane((v) => !v); setShowRackInfo(false); }}>
                <Avatar name={selTitle} userid={selGroup ? selGroup.group_id : selected} size={40} picB64={selContact?.pic_b64} />
                <span className="flex flex-col min-w-0">
                  <strong className="text-[15px] font-semibold leading-tight truncate">{selTitle}{selGroup && !selGroup.accepted ? " (invite)" : ""}</strong>
                  <span className="text-[13px] leading-tight truncate">
                    {selContact?.pending ? (
                      <span className="text-[#d4d4d4]">Friend request sent</span>
                    ) : selGroup ? (
                      <span className="text-[#8a8a8a]">{selGroup.members.length} members</span>
                    ) : (
                      <span className="text-[#8a8a8a]">sealed end-to-end</span>
                    )}
                  </span>
                </span>
              </button>
              <span className="flex-1" />
              <button className={`icon-btn ${showInfoPane ? "!bg-[#262626] !text-white" : ""}`} title="Toggle profile pane" aria-label="Toggle profile pane" onClick={() => { setInfoConv(selected); setShowInfoPane((v) => !v); setShowRackInfo(false); }}><FiUser size={18} /></button>
              <button className="icon-btn" title="Search in conversation" aria-label="Search in conversation" onClick={() => setShowChatSearch((v) => !v)}><FiSearch size={18} /></button>
              {selGroup && !selGroup.accepted && (
                <button className="btn-primary" style={{ padding: "7px 14px" }} disabled={busy} onClick={() => void act(async () => { await call("accept_group", { groupId: selGroup.group_id }); }, "Joined group")}>Join group</button>
              )}
            </header>

            {selRelayState === "err" && (
              <div className="px-4 py-2 bg-[#402020] text-[#ffb4a8] text-[13px] flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#ff8a7a] shrink-0" />
                Relay node unreachable — this chat is frozen. Sent messages queue sealed and deliver when it returns.
              </div>
            )}

            {pinnedMsg && (
              <div className="flex items-center gap-2.5 px-4 py-2 bg-[#1a1a1a] border-b border-white/[0.06] fade-in">
                <button type="button" className="flex items-center gap-2.5 flex-1 min-w-0 text-left hover:bg-[#222222] transition-colors rounded-md px-1 py-0.5" aria-label="Jump to pinned message" onClick={() => flashToMessage(selected, pinnedMsg.id)}>
                  <span className="text-[#a3a3a3] shrink-0"><FiPin size={15} /></span>
                  <span className="flex flex-col min-w-0 flex-1">
                    <span className="text-[11px] font-semibold text-[#d4d4d4]">Pinned message</span>
                    <span className="text-[13px] text-[#8a8a8a] truncate">{pinnedMsg.body || pinnedMsg.file?.name || "Attachment"}</span>
                  </span>
                </button>
                <button type="button" className="icon-btn !w-9 !h-9 shrink-0" aria-label="Unpin message" title="Unpin message" onClick={() => setPinnedMsgFor(selected, "")}><FiX size={14} /></button>
              </div>
            )}

            {showChatSearch && (
              <div className="flex items-center gap-2 px-4 py-2 bg-[#1a1a1a] fade-up">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#a3a3a3] pointer-events-none"><FiSearch size={15} /></span>
                  <input aria-label="Search messages" className="field !bg-[#262626]" style={{ paddingLeft: 38 }} placeholder="Search messages" value={chatQuery} onChange={(e) => { setChatQuery(e.target.value); setChatSearchIdx(0); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); jumpToMatch(e.shiftKey ? -1 : 1); } else if (e.key === "Escape") { setShowChatSearch(false); setChatQuery(""); } }} autoFocus />
                </div>
                <span className="text-xs text-[#8a8a8a]">{chatQ ? (history.length ? `${chatSearchIdx + 1}/${history.length}` : "0/0") : ""}</span>
                <button className="icon-btn !w-8 !h-8 text-sm" title="Previous match" aria-label="Previous match" disabled={!chatQ || history.length === 0} onClick={() => jumpToMatch(-1)}>↑</button>
                <button className="icon-btn !w-8 !h-8 text-sm" title="Next match" aria-label="Next match" disabled={!chatQ || history.length === 0} onClick={() => jumpToMatch(1)}>↓</button>
                <button type="button" aria-label="Close search" title="Close search" className="icon-btn" onClick={() => { setShowChatSearch(false); setChatQuery(""); }}><FiX size={17} /></button>
              </div>
            )}

            <div
              role="log"
              aria-live="polite"
              aria-label="Messages"
              ref={msgScrollRef}
              onScroll={(e) => { const el = e.currentTarget; const stick = el.scrollHeight - el.scrollTop - el.clientHeight < 180; stickRef.current = stick; setStickBottom((prev) => (prev === stick ? prev : stick)); }}
              className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-1.5 min-h-0 relative"
              style={{
                backgroundColor: chatBg || undefined,
                backgroundImage: wallpaperPattern === "dots" ? `radial-gradient(${resolvedTheme === "light" ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.035)"} 1px, transparent 1px)` : wallpaperPattern === "grid" ? `linear-gradient(${resolvedTheme === "light" ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.035)"} 1px, transparent 1px), linear-gradient(90deg, ${resolvedTheme === "light" ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.035)"} 1px, transparent 1px)` : wallpaperPattern === "gradient" ? "radial-gradient(1000px 520px at 85% -10%, color-mix(in srgb, var(--accent) 14%, transparent), transparent 60%), radial-gradient(800px 520px at -10% 110%, color-mix(in srgb, var(--accent) 9%, transparent), transparent 55%)" : undefined,
                backgroundSize: wallpaperPattern === "grid" ? "26px 26px" : wallpaperPattern === "dots" ? "22px 22px" : undefined,
              }}
            >
              {wallpaperPattern === "matrix" && <MatrixRain className="absolute inset-0 w-full h-full opacity-45 pointer-events-none" interval={90} />}
              <div className="relative flex flex-col gap-1.5 mt-auto w-full mx-auto" style={{ maxWidth: chatWidth === "narrow" ? 680 : chatWidth === "wide" ? 1040 : 840 }}>
              {history.map((m, i) => {
                const prev = history[i - 1];
                const showDay = !prev || dayLabel(prev.ts) !== dayLabel(m.ts);
                const grouped = chatLayout === "oneway" && !!prev && !showDay && prev.from_userid === m.from_userid && prev.dir === m.dir && !prev.deleted && !m.deleted && m.ts - prev.ts < 5 * 60 * 1000;
                return (
                  <div key={m.id} id={`msg-${m.id}`} className={`msg-item flex flex-col gap-1.5 ${highlightId === m.id ? "msg-flash rounded-md" : ""}`}>
                    {unreadAnchor === m.id && <div className="self-center flex items-center gap-3 w-full my-1.5 fade-in"><span className="h-px flex-1 bg-[#3dd68c]/40" /><span className="text-[11px] font-semibold text-[#3dd68c]">Unread</span><span className="h-px flex-1 bg-[#3dd68c]/40" /></div>}
                    {showDay && <div className="self-center bg-[#262626]/85 text-[#a3a3a3] text-xs font-semibold rounded-full px-3 py-1 my-2 sticky top-0 z-10">{dayLabel(m.ts)}</div>}
                    {chatLayout === "oneway" ? renderMsg(selected, m, grouped, i >= history.length - 3) : <div className={`flex ${m.dir === "out" ? "justify-end" : "justify-start"}`}>{renderMsg(selected, m, false, i >= history.length - 3)}</div>}
                  </div>
                );
              })}
              {typingActive && (
                <div className="self-start flex items-center gap-2.5 msg-in pt-1" aria-live="polite">
                  <span className="flex items-center gap-1 bg-[#262626] rounded-full px-3.5 py-2.5 shadow-sm">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="typing-dot w-1.5 h-1.5 rounded-full bg-[#a3a3a3] inline-block" style={{ animationDelay: `${i * 0.16}s` }} />
                    ))}
                  </span>
                  <span className="text-[13px] text-[#8a8a8a]">{typingLabel}</span>
                </div>
              )}
              {history.length === 0 && (
                <div className="flex flex-col items-center justify-center gap-3 py-10">
                  <Rings small />
                  <p className="text-white font-semibold m-0">No messages yet</p>
                  <p className="text-[#8a8a8a] text-[13px] m-0">Messages are sealed with xsro before they reach a relay mailbox.</p>
                </div>
              )}
              </div>
            </div>

            <div className="px-4 pb-3.5 pt-1.5 relative w-full" style={{ maxWidth: chatWidth === "narrow" ? 712 : chatWidth === "wide" ? 1072 : 872, marginInline: "auto" }}>
              {!stickBottom && (
                <button className="absolute -top-12 right-5 z-20 w-9 h-9 rounded-full bg-[#262626] shadow-xl flex items-center justify-center hover:bg-[#333333] fade-in text-lg leading-none" title="Jump to latest" aria-label="Jump to latest" onClick={() => { const el = msgScrollRef.current; if (el) { el.scrollTop = el.scrollHeight; stickRef.current = true; setStickBottom(true); } }}>↓</button>
              )}
              {editMsg && (
                <div className="flex items-center justify-between bg-[#1a1a1a] rounded-t-xl px-3.5 py-2 text-sm mb-0 border-b border-white/[0.04]">
                  <span className="text-[#d4d4d4] font-semibold">Edit message</span>
                  <button type="button" aria-label="Cancel edit" title="Cancel edit" className="icon-btn !w-8 !h-8" onClick={() => { setEditMsg(null); setComposer(""); }}><FiX size={15} /></button>
                </div>
              )}
              {!editMsg && replyMsg && (
                <div className="flex items-center justify-between bg-[#1a1a1a] rounded-t-xl px-3.5 py-2 mb-0 border-b border-white/[0.04]">
                  <span className="border-l-2 border-[#d4d4d4] pl-2 min-w-0">
                    <span className="block text-xs font-semibold text-[#d4d4d4]">{nameOf(replyMsg.from_userid)}</span>
                    <span className="block text-[13px] text-[#a3a3a3] truncate">{replyMsg.body || (replyMsg.file ? replyMsg.file.name : "")}</span>
                  </span>
                  <button type="button" aria-label="Cancel reply" title="Cancel reply" className="icon-btn !w-8 !h-8 shrink-0" onClick={() => setReplyMsg(null)}><FiX size={15} /></button>
                </div>
              )}
              {pendingFiles.map((pf, pfIndex) => (
                <div key={pfIndex} className="flex items-center justify-between bg-[#1a1a1a] rounded-t-xl px-3.5 py-2 mb-0 border-b border-white/[0.04]">
                  <span className="flex items-center gap-2 text-sm min-w-0">{pf.mime.startsWith("image/") ? <img src={dataUrl(pf.mime, pf.data_b64)} alt={pf.name} className="w-9 h-9 rounded object-cover shrink-0" /> : <FiFileText size={16} className="text-[#d4d4d4] shrink-0" />}<span className="truncate">{pf.name}</span><span className="text-[#8a8a8a] text-xs shrink-0">{fmtBytes(pf.size)}</span></span>
                  <button type="button" aria-label="Remove attachment" title="Remove attachment" className="icon-btn !w-8 !h-8 shrink-0" onClick={() => setPendingFiles((v) => v.filter((_, i) => i !== pfIndex))}><FiX size={15} /></button>
                </div>
              ))}

              {shortcodeToken !== null && shortcodeMatches.length > 0 && (
                <div className="absolute bottom-full left-4 mb-2 bg-[#262626] rounded-md p-1.5 shadow-2xl z-40 fade-up flex flex-col max-w-[92vw]">
                  <div className="flex gap-0.5 overflow-x-auto">
                    {shortcodeMatches.map(([em, nm], i) => (
                      <button key={em + nm} title={nm} onMouseDown={(e) => { e.preventDefault(); acceptShortcode(withTone(em, skinTone)); }} onMouseEnter={() => setShortcodeIdx(i)} className={`text-[22px] p-1.5 rounded transition-colors ${i === shortcodeIdx ? "bg-white/10" : "hover:bg-white/[0.06]"}`}>{withTone(em, skinTone)}</button>
                    ))}
                  </div>
                </div>
              )}

              {mentionToken !== null && mentionFiltered.length > 0 && (
                <div className="absolute bottom-full left-4 mb-2 w-80 max-w-[90vw] bg-[#262626] rounded-md p-1.5 shadow-2xl z-40 fade-up flex flex-col">
                  <p className="text-[11px] font-semibold text-[#8a8a8a] px-2 pt-1 pb-1.5 m-0">Mention</p>
                  {mentionFiltered.slice(0, 8).map((c, i) => (
                    <button key={c.userid} onMouseDown={(e) => { e.preventDefault(); acceptMention(c); }} onMouseEnter={() => setMentionIdx(i)} className={`flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left w-full ${i === mentionIdx ? "bg-white/10" : ""}`}>
                      <Avatar name={c.name} userid={c.userid} size={28} picB64={picFor(c.userid)} />
                      <span className="text-sm font-medium truncate flex-1">{c.name}</span>
                      <span className="text-[11px] font-mono text-[#a3a3a3]">{shortId(c.userid)}</span>
                    </button>
                  ))}
                </div>
              )}

              {showGif && (
                <div className="absolute bottom-full left-4 mb-2 w-[384px] max-w-[94vw] bg-[#262626] rounded-md shadow-2xl z-30 fade-up flex flex-col overflow-hidden">
                  <div className="p-2.5 pb-2">
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a3a3a3] pointer-events-none"><FiSearch size={14} /></span>
                      <input aria-label="Search GIFs" className="field !bg-[#1a1a1a]" style={{ paddingLeft: 34, paddingTop: 7, paddingBottom: 7 }} placeholder="Search GIFs" value={gifQuery} onChange={(e) => setGifQuery(e.target.value)} />
                    </div>
                  </div>
                  <div className="overflow-y-auto max-h-[300px] px-2.5 pb-2.5 min-h-[140px]">
                    {favGifs.length > 0 && (
                      <>
                        <p className="text-[11px] font-semibold text-[#8a8a8a] pt-1 pb-1.5 m-0">Favorites — no API key needed</p>
                        <div className="grid grid-cols-2 gap-2 pb-2.5">
                          {favGifs.map((g) => (
                            <button key={g.full} title={g.title} onClick={() => insertGifLink(g)} className="rounded-md overflow-hidden block w-full transition-opacity hover:opacity-90">
                              <img src={g.preview} alt={g.title} loading="lazy" className="w-full aspect-video object-cover block" />
                            </button>
                          ))}
                        </div>
                        <div className="h-px bg-white/[0.06] my-1" />
                      </>
                    )}
                    {!gifApiKey ? (
                      <div className="flex flex-col items-center gap-3 py-6 text-center">
                        <p className="text-sm text-[#8a8a8a] m-0 leading-relaxed max-w-[280px]">Add your {gifProvider === "klippy" ? "Klippy" : "GIPHY"} API key in Settings to search GIFs. Free keys take a minute to get.</p>
                        <button className="btn-primary" style={{ padding: "8px 14px" }} onClick={() => { setShowGif(false); setModal("settings"); setSettingsTab("gifs"); }}>Open GIF settings</button>
                      </div>
                    ) : gifLoading ? (
                      <div className="grid grid-cols-2 gap-2">
                        {[0, 1, 2, 3].map((i) => (<div key={i} className="skeleton aspect-video rounded-md w-full" />))}
                      </div>
                    ) : gifError ? (
                      <div className="flex flex-col items-center gap-3 py-6 text-center">
                        <p className="text-sm text-[#ff8a7a] m-0 leading-relaxed max-w-[300px] break-words">{gifError}</p>
                        <button className="btn !py-1.5 !text-sm" onClick={() => void searchGifs(gifQuery)}>Retry</button>
                      </div>
                    ) : gifResults.length === 0 ? (
                      <p className="text-center text-sm text-[#8a8a8a] py-8 m-0">No GIFs found</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {gifResults.map((g) => (
                          <div key={g.full} className="relative group/gif">
                            <button title={g.title} onClick={() => insertGifLink(g)} className="rounded-md overflow-hidden block w-full transition-opacity hover:opacity-90">
                              <img src={g.preview} alt={g.title} loading="lazy" className="w-full aspect-video object-cover block" />
                            </button>
                            <button title={favGifs.some((x) => x.full === g.full) ? "Remove from favorites" : "Save to favorites"} aria-label={favGifs.some((x) => x.full === g.full) ? "Remove from favorites" : "Save to favorites"} onClick={() => { const isFav = favGifs.some((x) => x.full === g.full); toggleFavGif(g); showToast(isFav ? "Removed from favorites" : "Saved to favorites"); }} className={`absolute top-1 right-1 w-6 h-6 rounded-full text-[13px] flex items-center justify-center transition-opacity ${favGifs.some((x) => x.full === g.full) ? "bg-[#e5e5e5] text-black opacity-100" : "bg-black/60 text-white opacity-0 group-hover/gif:opacity-100 focus-visible:opacity-100 focus-within:opacity-100"}`}>★</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="h-9 shrink-0 border-t border-white/[0.06] flex items-center px-2.5 text-[11px] text-[#a3a3a3]">
                    Powered by {gifProvider === "klippy" ? "Klippy" : "GIPHY"} · sends as link, previews inline
                  </div>
                </div>
              )}

              {showEmoji && (
                <div className="absolute bottom-full left-4 mb-2 w-[384px] max-w-[94vw] bg-[#262626] rounded-md shadow-2xl z-30 fade-up flex flex-col overflow-hidden">
                  <div className="p-2.5 pb-2">
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a3a3a3] pointer-events-none"><FiSearch size={14} /></span>
                      <input aria-label="Search emoji" className="field !bg-[#1a1a1a]" style={{ paddingLeft: 34, paddingTop: 7, paddingBottom: 7 }} placeholder="Find the perfect emoji" value={emojiQuery} onChange={(e) => setEmojiQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const first = emojiQuery.trim() ? EMOJI_CATS.flatMap((c) => c.emojis).find(([em, nm]) => nm.includes(emojiQuery.trim().toLowerCase()) || em.includes(emojiQuery.trim())) : (recents[0] ?? EMOJI_CATS.find((c) => c.name === emojiCat)?.emojis[0]); if (first) chooseEmoji(first[0], first[1]); } }} />
                    </div>
                  </div>
                  <div className="flex min-h-0">
                    <div className="w-11 shrink-0 flex flex-col items-center gap-1 py-1.5 overflow-y-auto max-h-[280px] border-r border-white/[0.05]">
                      {EMOJI_CATS.map((cat) => (
                        <button key={cat.name} title={cat.name} aria-label={cat.name} onClick={() => { setEmojiCat(cat.name); setEmojiQuery(""); }} className={`w-8 h-8 rounded-md text-[17px] flex items-center justify-center transition-colors shrink-0 ${emojiCat === cat.name && !emojiQuery.trim() ? "bg-white/10" : "opacity-60 hover:opacity-100 hover:bg-white/[0.06]"}`}>{EMOJI_CAT_ICONS[cat.name] ?? "🙂"}</button>
                      ))}
                    </div>
                    <div className="flex-1 min-w-0 px-2.5 pb-2 overflow-y-auto max-h-[280px]" onMouseLeave={() => setPreviewEmoji(null)}>
                      {emojiQuery.trim() ? (
                        <>
                          <p className="text-[11px] font-semibold text-[#8a8a8a] pt-1.5 pb-1.5 m-0">Results</p>
                          <div className="grid grid-cols-8 gap-0.5">
                            {EMOJI_CATS.flatMap((c) => c.emojis).filter(([em, nm]) => nm.includes(emojiQuery.trim().toLowerCase()) || em.includes(emojiQuery.trim())).map(([em, nm]) => emojiBtn(em, nm))}
                          </div>
                          {EMOJI_CATS.flatMap((c) => c.emojis).filter(([em, nm]) => nm.includes(emojiQuery.trim().toLowerCase()) || em.includes(emojiQuery.trim())).length === 0 && (
                            <p className="text-center text-xs text-[#8a8a8a] py-4 m-0">No emoji matches “{emojiQuery.trim()}”</p>
                          )}
                        </>
                      ) : (
                        <>
                          {emojiCat === "Smileys" && recents.length > 0 && (
                            <>
                              <p className="text-[11px] font-semibold text-[#8a8a8a] pt-1.5 pb-1.5 m-0">Frequently used</p>
                              <div className="grid grid-cols-8 gap-0.5">{recents.map(([em, nm]) => emojiBtn(em, nm))}</div>
                            </>
                          )}
                          <p className="text-[11px] font-semibold text-[#8a8a8a] pt-2 pb-1.5 m-0">{emojiCat}</p>
                          <div className="grid grid-cols-8 gap-0.5">
                            {(EMOJI_CATS.find((c) => c.name === emojiCat)?.emojis ?? []).map(([em, nm]) => emojiBtn(em, nm))}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="h-12 shrink-0 border-t border-white/[0.06] flex items-center gap-2 px-2.5">
                    <span className="text-[26px] leading-none w-8 text-center shrink-0">{previewEmoji ? previewEmoji.em : "🙂"}</span>
                    <span className="text-sm font-medium truncate flex-1">{previewEmoji ? `:${previewEmoji.nm.replace(/\s+/g, "_").toLowerCase()}:` : "Pick an emoji"}</span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {SKIN_TONES.map((t) => (
                        <button key={t || "default"} title={t ? "Skin tone" : "Default skin tone"} aria-label={t ? "Skin tone" : "Default skin tone"} onClick={() => { setSkinTone(t); try { localStorage.setItem("roat_skin_tone", t); } catch {} }} className={`w-7 h-7 rounded-full text-[14px] flex items-center justify-center transition-opacity hover:opacity-100 ${skinTone === t ? "ring-2 ring-white/70" : "opacity-60 hover:opacity-100"}`}>{"👋" + t}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {recording ? (
                <div className="flex items-center gap-3 bg-[#1a1a1a] rounded-md px-3 py-2.5 fade-in">
                  <span className="rec-dot shrink-0" />
                  <span className="font-mono text-sm shrink-0">{`${Math.floor(recSecs / 60)}:${String(recSecs % 60).padStart(2, "0")}`}</span>
                  <span className="text-sm text-[#8a8a8a] flex-1 truncate">Recording voice note…</span>
                  <button className="btn !py-1.5 !text-sm shrink-0" onClick={() => stopRecording(false)}>Cancel</button>
                  <button className="btn-primary !py-1.5 !px-3.5 !text-sm shrink-0" onClick={() => stopRecording(true)}>Send</button>
                </div>
              ) : (
              <div className="flex items-end gap-1.5 bg-[#1a1a1a] rounded-md px-2 py-1.5 relative">
                <button className="icon-btn shrink-0" title="Emoji" aria-label="Emoji" disabled={sending} onClick={() => { setShowEmoji((v) => !v); setShowGif(false); }}><FiSmile size={21} /></button>
                {gifEnabled && <button className="shrink-0 h-9 px-2 rounded-md text-[11px] font-semibold tracking-wide border border-white/25 text-[#a3a3a3] hover:text-white hover:border-white/50 transition-colors" title="GIFs" disabled={sending} onClick={() => { setShowGif((v) => !v); setShowEmoji(false); }}>GIF</button>}
                <textarea
                  aria-label="Message"
                  ref={composerRef}
                  rows={1}
                  className="flex-1 bg-transparent border-none outline-none text-[15px] leading-relaxed text-white placeholder-[#a3a3a3] px-1 py-2 min-w-0 resize-none overflow-y-auto"
                  placeholder={selGroup && !selGroup.accepted ? "Join the group to message it" : "Message"}
                  value={composer}
                  disabled={!!(selGroup && !selGroup.accepted)}
                  onChange={(e) => { onComposerChange(e.target.value); syncMention(e.target.value, e.target.selectionStart ?? e.target.value.length); syncShortcode(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
                  onKeyDown={(e) => {
                    if (shortcodeToken !== null && shortcodeMatches.length > 0) {
                      if (e.key === "ArrowDown") { e.preventDefault(); setShortcodeIdx((i) => (i + 1) % shortcodeMatches.length); return; }
                      if (e.key === "ArrowUp") { e.preventDefault(); setShortcodeIdx((i) => (i - 1 + shortcodeMatches.length) % shortcodeMatches.length); return; }
                      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); const pick = shortcodeMatches[Math.min(shortcodeIdx, shortcodeMatches.length - 1)]; if (pick) acceptShortcode(withTone(pick[0], skinTone)); return; }
                      if (e.key === "Escape") { setShortcodeToken(null); return; }
                    }
                    if (mentionToken !== null && mentionFiltered.length > 0) {
                      if (e.key === "ArrowDown") { e.preventDefault(); setMentionIdx((i) => (i + 1) % mentionFiltered.length); return; }
                      if (e.key === "ArrowUp") { e.preventDefault(); setMentionIdx((i) => (i - 1 + mentionFiltered.length) % mentionFiltered.length); return; }
                      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); acceptMention(mentionFiltered[Math.min(mentionIdx, mentionFiltered.length - 1)]); return; }
                      if (e.key === "Escape") { setMentionToken(null); return; }
                    }
                    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                      if (editMsg) { setEditMsg(null); setComposer(""); e.preventDefault(); return; }
                      if (replyMsg) { setReplyMsg(null); e.preventDefault(); return; }
                    }
                    if (e.key === "ArrowUp" && !e.nativeEvent.isComposing && composer === "" && !editMsg && !replyMsg) {
                      const lastOwn = [...(snap?.history?.[selected] ?? [])].reverse().find((x) => x.dir === "out" && !x.deleted);
                      if (lastOwn) { e.preventDefault(); setEditMsg(lastOwn); setComposer(lastOwn.body); return; }
                    }
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
                  }}
                />
                <input ref={fileInputRef} type="file" multiple accept="image/*,audio/*,video/*,application/pdf,text/*,.zip,.gz" aria-label="Attach files" className="hidden" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
                <button className="icon-btn shrink-0" title="Attach files (images compressed to 512 KB)" aria-label="Attach files (images compressed to 512 KB)" disabled={sending} onClick={() => fileInputRef.current?.click()}><FiPaperclip size={20} /></button>
                <button className="icon-btn shrink-0" title="Record voice note" aria-label="Record voice note" disabled={sending} onClick={() => void startRecording()}><FiMic size={19} /></button>
                <button
                  className="send-btn shrink-0 w-11 h-11 rounded-md flex items-center justify-center transition-colors disabled:opacity-40"
                  disabled={sending || (!composer.trim() && pendingFiles.length === 0)}
                  onClick={() => void send()}
                  aria-label="Send message"
                >
                  {sending ? (<span className="flex items-center gap-1" aria-label="Sending"><span className="typing-dot w-1.5 h-1.5 rounded-full bg-current inline-block" /><span className="typing-dot w-1.5 h-1.5 rounded-full bg-current inline-block" style={{ animationDelay: "0.16s" }} /><span className="typing-dot w-1.5 h-1.5 rounded-full bg-current inline-block" style={{ animationDelay: "0.32s" }} /></span>) : <FiSend size={19} />}
                </button>
              </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8">
            <Rings />
            <h2 className="font-display font-semibold text-[26px] m-0">Pick a conversation</h2>
            <p className="text-[#8a8a8a] text-sm m-0">Add a person with their contact card, or create a group.</p>
            <div className="flex gap-2">
              <button className="btn-primary" onClick={() => setModal("add")}>Add a person</button>
              <button className="btn" onClick={() => void act(async () => { setCardText(await call<string>("export_card")); setModal("card"); })}>Share my card</button>
            </div>
          </div>
        )}
      </main>
      {showInfoPane && (infoGroup || infoContact) && (
        <div aria-hidden="true" className="fixed inset-0 bg-black/70 fade-in flex items-center justify-center z-50 p-4" onClick={() => setShowInfoPane(false)}>
        <aside role="dialog" aria-modal="true" aria-label="Chat info" className="w-[520px] max-w-[96vw] max-h-[88vh] rounded-xl bg-[#1a1a1a] shadow-2xl ring-1 ring-white/[0.06] flex flex-col min-h-0 fade-in" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] shrink-0">
            <span className="font-semibold text-sm">{infoGroup ? "Group info" : "User info"}</span>
            <button className="icon-btn !w-8 !h-8" onClick={() => setShowInfoPane(false)} aria-label="Close info pane"><FiX size={16} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 min-h-0">
            {infoGroup && (
              <>
                <div className="flex flex-col items-center gap-2 py-2">
                  <Avatar name={infoGroup.name} userid={infoGroup.group_id} size={84} />
                  <h4 className="font-display font-semibold text-[20px] m-0">{infoGroup.name}</h4>
                  <span className="text-[#8a8a8a] text-[13px]">{infoGroup.members.length} members · owner {nameOf(infoGroup.owner_userid)}{infoGroup.owner_userid === snap.userid ? " (you)" : ""} · revision {infoGroup.revision}</span>
                </div>
                {infoGroup.owner_userid === snap.userid && (
                  <>
                    <label className="text-[13px] font-semibold text-[#d4d4d4]">Group name</label>
                    <div className="flex gap-2">
                      <input aria-label="Group name" className="field flex-1" value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)} />
                      <button className="btn" disabled={!renameDraft.trim() || renameDraft === infoGroup.name || busy} onClick={() => void act(async () => { await call("rename_group", { groupId: infoGroup.group_id, name: renameDraft }); }, "Group renamed")}>Save</button>
                    </div>
                    {memberCandidates.length > 0 && (
                      <>
                        <label className="text-[13px] font-semibold text-[#d4d4d4]">Add members</label>
                        <div className="flex flex-col gap-0.5 max-h-44 overflow-y-auto">
                          {memberCandidates.map((c) => (
                            <label key={c.userid} className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-white/[0.04] cursor-pointer select-none">
                              <input type="checkbox" checked={addMembersSel.includes(c.userid)} className="w-4 h-4 accent-neutral-300 shrink-0" onChange={(e) => setAddMembersSel((v) => e.target.checked ? [...v, c.userid] : v.filter((x) => x !== c.userid))} />
                              <Avatar name={c.name} userid={c.userid} size={34} picB64={c.pic_b64} />
                              <span className="text-sm font-medium truncate">{c.name || shortId(c.userid)}</span>
                            </label>
                          ))}
                        </div>
                        <button className="btn self-start" disabled={!addMembersSel.length || busy} onClick={() => void act(async () => { const ids = [...addMembersSel]; for (const id of ids) await call("add_group_member", { groupId: infoGroup.group_id, userid: id }); setAddMembersSel([]); }, "Member(s) added")}>Add selected{addMembersSel.length ? ` (${addMembersSel.length})` : ""}</button>
                      </>
                    )}
                    <label className="text-[13px] font-semibold text-[#d4d4d4]">Add by contact card</label>
                    <textarea className="field font-mono !text-xs" rows={3} aria-label="Paste a contact card to add someone new" placeholder="Paste a contact card to add someone new" value={groupCardText} onChange={(e) => setGroupCardText(e.target.value)} onPaste={pasteCardHandler(setGroupCardText)} />
                    <button className="btn self-start" disabled={!groupCardText.trim() || busy} onClick={() => void (async () => { try { setBusy(true); const r = await call<{ userid: string }>("add_contact", { card: groupCardText, name: "" }); await call("add_group_member", { groupId: infoGroup.group_id, userid: r.userid }); setGroupCardText(""); await refresh(); showToast("Member added"); } catch (e) { setError(String(e)); } finally { setBusy(false); } })()}>Add from card</button>
                    <button className="btn self-start" disabled={busy} onClick={() => void act(async () => { const code = await call<string>("export_invite", { kind: "group", id: infoGroup.group_id }); await copyText(code, "Group invite copied"); })}>Copy invite</button>
                  </>
                )}
                <label className="text-[13px] font-semibold text-[#d4d4d4] mt-1">Members</label>
                <div className="flex flex-col gap-0.5">
                  {infoGroup.members.map((uid) => (
                    <div key={uid} tabIndex={0} role="button" aria-label={`View profile of ${nameOf(uid)}`} className="flex items-center gap-3 px-2 py-1.5 rounded-md hover:bg-white/[0.04] cursor-pointer" onClick={() => { setProfileUser(uid); setModal("profile"); }} onKeyDown={(ev) => { if (ev.target !== ev.currentTarget) return; if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setProfileUser(uid); setModal("profile"); } }}>
                      <Avatar name={nameOf(uid)} userid={uid} size={38} picB64={picFor(uid)} />
                      <span className="flex flex-col min-w-0 flex-1">
                        <strong className="text-sm font-semibold truncate">{nameOf(uid)}{uid === snap.userid ? " (you)" : ""}</strong>
                        <span className="text-xs text-[#a3a3a3] font-mono truncate">{shortId(uid)}</span>
                      </span>
                      {uid === infoGroup.owner_userid && <span className="text-[11px] font-semibold bg-white/10 rounded px-1.5 py-0.5 shrink-0">owner</span>}
                      {infoGroup.owner_userid === snap.userid && uid !== snap.userid && (removeFor === uid ? (
                        <button className="btn !py-1 !px-2.5 !text-xs !bg-[#5c2323] !text-[#ffb4a8] shrink-0" title="Tap again to confirm removal" onClick={(ev) => { ev.stopPropagation(); void act(async () => { await call("remove_group_member", { groupId: infoGroup.group_id, userid: uid }); setRemoveFor(null); }, "Member removed"); }}>Remove?</button>
                      ) : (
                        <button className="icon-btn !w-8 !h-8 hover:!text-red-300 shrink-0" title="Remove member" aria-label="Remove member" onClick={(ev) => { ev.stopPropagation(); setRemoveFor(uid); }}><FiX size={15} /></button>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 mt-1">
                  <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_pinned", { conv: infoConv, pinned: !(snap.pinned ?? []).includes(infoConv) }); })}>
                    {(snap.pinned ?? []).includes(infoConv) ? "Unpin" : "Pin"} chat
                  </button>
                  <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_archived", { conv: infoConv, archived: !(snap.archived ?? []).includes(infoConv) }); setShowInfoPane(false); })}>
                    {(snap.archived ?? []).includes(infoConv) ? "Unarchive" : "Archive"} chat
                  </button>
                </div>
                {infoGroup.owner_userid === snap.userid && (
                  <button
                    className={`btn justify-center ${convertArmed ? "!bg-[#5c2323] !text-[#ffb4a8]" : ""}`}
                    disabled={busy}
                    onClick={() => {
                      if (!convertArmed) { setConvertArmed(true); showToast("Tap again to create a server from this group"); return; }
                      void act(async () => { await call("convert_group_to_rack", { groupId: infoGroup.group_id }); setConvertArmed(false); }, "Server created — find it in the Servers section");
                    }}
                  >
                    {convertArmed ? "Tap again to convert to server" : "Convert to server"}
                  </button>
                )}
                <button
                  className={`btn justify-center ${leaveArmed ? "!bg-[#5c2323] !text-[#ffb4a8]" : "!text-[#ff8a7a]"}`}
                  onClick={() => {
                    if (!leaveArmed) { setLeaveArmed(true); return; }
                    void act(async () => {
                      await call("leave_group", { groupId: infoGroup.group_id });
                      setSelected(""); setShowInfoPane(false);
                    }, "Left group");
                  }}
                >
                  {leaveArmed ? "Tap again to confirm leave" : "Leave group"}
                </button>
              </>
            )}

            {infoContact && (
              <>
                <div className="flex flex-col items-center gap-2 py-2">
                  <Avatar name={infoContact.name} userid={infoContact.userid} size={84} picB64={infoContact.pic_b64} />
                  <h4 className="font-display font-semibold text-[20px] m-0">{infoContact.name || shortId(infoContact.userid)}</h4>
                  <span className="text-[#a3a3a3] text-xs font-mono break-all text-center px-4">{infoContact.userid}</span>
                </div>
                <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-2">
                  <p className="flex items-center gap-2 font-semibold text-sm m-0 text-[#d4d4d4]"><FiShield size={16} /> Fingerprints</p>
                  <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Recipient key<br /><span className="text-[#e8e5e0]">{infoContact.recipient_key_id}</span></p>
                  <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Signer key<br /><span className="text-[#e8e5e0]">{infoContact.sender_key_id}</span></p>
                  <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Only these keys can send you messages. Compare out-of-band to verify identity.</p>
                </div>
                {infoContact.pending && <p className="text-xs bg-[#262626] rounded-md px-3 py-2 m-0 leading-relaxed">Friend request sent — waiting for them to accept. They become a normal contact once they do.</p>}
                <div className="flex gap-2">
                  <button className="btn flex-1 justify-center" onClick={() => { setProfileUser(infoContact.userid); setModal("profile"); }}><FiUser size={15} /> View profile</button>
                  {infoContact.pending && <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("send_friend_request", { toUserid: infoContact.userid }); }, "Friend request sent")}>Resend request</button>}
                </div>
                <div className="flex gap-2">
                  <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_pinned", { conv: infoConv, pinned: !(snap.pinned ?? []).includes(infoConv) }); })}>
                    {(snap.pinned ?? []).includes(infoConv) ? "Unpin" : "Pin"} chat
                  </button>
                  <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_archived", { conv: infoConv, archived: !(snap.archived ?? []).includes(infoConv) }); setShowInfoPane(false); setSelected(""); })}>
                    {(snap.archived ?? []).includes(infoConv) ? "Unarchive" : "Archive"} chat
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
        </div>
      )}


      {showSwitcher && (
        <div aria-hidden="true" className="fixed inset-0 bg-black/70 fade-in flex items-start justify-center z-[60] p-4 pt-[10vh]" onClick={() => setShowSwitcher(false)}>
          <div role="dialog" aria-modal="true" aria-label="Quick switcher" className="w-[560px] max-w-[94vw] bg-[#262626] rounded-xl shadow-2xl ring-1 ring-white/10 p-3 flex flex-col gap-2 fade-up" onClick={(e) => e.stopPropagation()}>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#a3a3a3] pointer-events-none"><FiSearch size={16} /></span>
              <input aria-label="Jump to a chat or search all messages" aria-activedescendant={switcherPoolLen > 0 ? `switcher-item-${Math.min(switcherIdx, switcherPoolLen - 1)}` : undefined} className="field !bg-[#1a1a1a]" style={{ paddingLeft: 38 }} placeholder="Jump to a chat or search all messages" value={switcherQuery} autoFocus onChange={(e) => { setSwitcherQuery(e.target.value); setSwitcherIdx(0); }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setSwitcherIdx((i) => Math.min(i + 1, Math.max(0, switcherPoolLen - 1))); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); setSwitcherIdx((i) => Math.max(0, i - 1)); }
                  else if (e.key === "Enter") {
                    const idx = Math.min(switcherIdx, Math.max(0, switcherPoolLen - 1));
                    if (idx < switcherChats.length) { const c = switcherChats[idx]; if (c) { setShowSwitcher(false); void openConv(c.conv); } }
                    else { const r = switcherMsgs[idx - switcherChats.length]; if (r) { setShowSwitcher(false); flashToMessage(r.conv, r.m.id); } }
                  }
                  else if (e.key === "Escape") setShowSwitcher(false);
                }} />
            </div>
            <div className="max-h-[52vh] overflow-y-auto flex flex-col gap-0.5 pr-0.5">
              {switcherChats.map((e, i) => (
                <button key={e.conv} id={`switcher-item-${i}`} onMouseEnter={() => setSwitcherIdx(i)} onClick={() => { setShowSwitcher(false); void openConv(e.conv); }} className={`flex items-center gap-3 px-2.5 py-2 rounded-md text-left w-full transition-colors ${i === switcherIdx ? "bg-white/10" : "hover:bg-white/[0.05]"}`}>
                  <Avatar name={e.title} userid={e.avatarId} size={36} picB64={e.contact?.pic_b64} />
                  <span className="flex flex-col min-w-0 flex-1">
                    <span className="text-sm font-semibold truncate">{e.title}</span>
                    <span className="text-xs text-[#8a8a8a] truncate">{previewOf(e)}</span>
                  </span>
                  {e.unread > 0 && <span className="badge-accent min-w-5 h-5 px-1.5 rounded text-[11px] font-semibold flex items-center justify-center shrink-0">{e.unread}</span>}
                </button>
              ))}
              {switcherMsgs.length > 0 && <p className="text-[11px] font-semibold text-[#8a8a8a] px-2 pt-2 pb-1 m-0">Messages</p>}
              {switcherMsgs.map((r, ri) => {
                const i = switcherChats.length + ri;
                const isGroup = r.conv.startsWith("group:");
                const title = isGroup ? (groups.find((g) => `group:${g.group_id}` === r.conv)?.name ?? "Group") : nameOf(r.conv);
                const body = r.m.body || r.m.file?.name || "";
                const at = body.toLowerCase().indexOf(switcherQ);
                const snippet = at > 0 ? `…${body.slice(Math.max(0, at - 24), at + 48)}` : body.slice(0, 72);
                return (
                  <button key={r.m.id} id={`switcher-item-${i}`} onMouseEnter={() => setSwitcherIdx(i)} onClick={() => { setShowSwitcher(false); flashToMessage(r.conv, r.m.id); }} className={`flex items-center gap-3 px-2.5 py-2 rounded-md text-left w-full transition-colors ${i === switcherIdx ? "bg-white/10" : "hover:bg-white/[0.05]"}`}>
                    <Avatar name={title} userid={isGroup ? r.conv.slice(6) : r.conv} size={36} picB64={isGroup ? undefined : picFor(r.conv)} />
                    <span className="flex flex-col min-w-0 flex-1">
                      <span className="text-sm font-semibold truncate">{title}</span>
                      <span className="text-xs text-[#8a8a8a] truncate">{snippet}</span>
                    </span>
                    <span className="text-[11px] text-[#a3a3a3] shrink-0">{fmtListTime(r.m.ts)}</span>
                  </button>
                );
              })}
              {switcherPoolLen === 0 && <p className="text-center text-sm text-[#8a8a8a] py-6 m-0">No matches</p>}
            </div>
            <p className="text-[11px] text-[#a3a3a3] m-0 px-1">↑↓ navigate · ↵ open · esc close · Ctrl+K anywhere</p>
          </div>
        </div>
      )}

      {showSetupReplay && (
        <div className={`fixed inset-0 z-[70] bg-[#111111] flex items-center justify-center overflow-hidden p-4 ${resolvedTheme === "light" ? "theme-light" : resolvedTheme === "amoled" ? "theme-amoled" : ""}`}>
          <div className="relative w-[480px] max-w-[94vw] rounded-md bg-[#1a1a1a] p-8 shadow-[0_12px_32px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.06] flex flex-col gap-4 fade-up max-h-[92vh] overflow-y-auto">
            <div className="flex items-center gap-4">
              <img src="/logo.png" alt="roat logo" className="w-12 h-12 rounded-md shadow-lg select-none" />
              <div>
                <h1 className="font-display font-semibold text-[28px] leading-none m-0">roat</h1>
                <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">First-time setup</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 justify-center" aria-hidden="true">
              {[0, 1, 2].map((i) => (<span key={i} className={`h-1.5 rounded-full transition-colors duration-300 ${i <= setupReplayStage ? "w-6 badge-accent" : "w-1.5 bg-white/20"}`} />))}
            </div>
            {setupReplayStage === 0 && (
              <>
                <h2 className="font-display font-semibold text-[22px] m-0">Make it yours</h2>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Theme, accent, wallpaper and font — same choices as the welcome flow, applied instantly.</p>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Theme</label>
                <div className="flex bg-[#111111] rounded-md p-0.5 self-start">
                  {([["dark", "Dark"], ["light", "Light"], ["amoled", "AMOLED"], ["system", "System"]] as const).map(([v, l]) => (
                    <button key={v} onClick={() => setTheme(v)} className={`px-4 py-1.5 rounded text-sm font-semibold transition-colors ${theme === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                  ))}
                </div>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Accent color</label>
                <div className="flex items-center gap-2.5 flex-wrap">
                  {ACCENT_PRESETS.map((p) => (
                    <button key={p.id} title={p.name} aria-label={p.name} onClick={() => { setAccentPresetId(p.id); setAccentCustom(""); }} className={`w-9 h-9 rounded-full ${!accentCustom && accentPresetId === p.id ? "ring-2 ring-white/80 ring-offset-2 ring-offset-[#1a1a1a]" : ""}`} style={{ background: p.accent }} />
                  ))}
                  <label className="flex items-center gap-2 text-sm cursor-pointer ml-1"><input type="color" title="Custom accent" aria-label="Custom accent" value={accentCustom || "#38bdf8"} onChange={(e) => setAccentCustom(e.target.value)} className="w-9 h-9 rounded-full cursor-pointer bg-transparent border border-white/20 p-0.5" /> Custom</label>
                </div>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Chat wallpaper</label>
                <div className="flex bg-[#111111] rounded-md p-0.5 self-start flex-wrap">
                  {([["dots", "Dots"], ["grid", "Grid"], ["matrix", "Matrix"], ["gradient", "Gradient"], ["none", "None"]] as const).map(([v, l]) => (
                    <button key={v} onClick={() => setWallpaperPattern(v)} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${wallpaperPattern === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                  ))}
                </div>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Font</label>
                <div className="flex bg-[#111111] rounded-md p-0.5 self-start flex-wrap">
                  {FONT_OPTIONS.map((f) => (
                    <button key={f.id} onClick={() => setFontId(f.id)} style={{ fontFamily: f.stack }} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${fontId === f.id ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{f.name}</button>
                  ))}
                </div>
                <button className="btn-primary w-full" style={{ padding: "12px 18px" }} onClick={() => setSetupReplayStage(1)}>Continue</button>
              </>
            )}
            {setupReplayStage === 1 && (
              <>
                <h2 className="font-display font-semibold text-[22px] m-0">Connect to the network</h2>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Relay nodes store your sealed mailboxes; hubs list live nodes. Comma-separate multiple nodes.</p>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Relay node(s)</label>
                <input className="field font-mono !text-[13px]" aria-label="Relay node address" placeholder="host:port or https://relay.example.workers.dev" value={wizardNode} onChange={(e) => setWizardNode(e.target.value)} />
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Hub directory</label>
                <input className="field font-mono !text-[13px]" aria-label="Hub address" placeholder="hub.example:4002" value={wizardHubAddr} onChange={(e) => setWizardHubAddr(e.target.value)} />
                <input className="field font-mono !text-[13px]" aria-label="Hub fingerprint (recommended)" placeholder="Hub fingerprint (recommended)" value={wizardHubFp} onChange={(e) => setWizardHubFp(e.target.value)} />
                <div className="flex gap-2 items-center">
                  <button className="btn-ghost" onClick={() => setSetupReplayStage(0)}>Back</button>
                  <span className="flex-1" />
                  <button className="btn" onClick={() => setSetupReplayStage(2)}>Skip</button>
                  <button className="btn-primary" disabled={busy} onClick={() => void applyReplayNetwork()}>Apply & continue</button>
                </div>
              </>
            )}
            {setupReplayStage === 2 && (
              <>
                <h2 className="font-display font-semibold text-[22px] m-0 text-center">Your identity card</h2>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed text-center">Share it so others can add you and see your profile picture.</p>
                <div className="flex justify-center py-1">
                  <IdentityCard name={snap.display_name || "roat user"} userid={snap.userid ?? ""} senderKeyId={snap.sender_key_id} picB64={snap.profile_pic_b64} />
                </div>
                <div className="flex gap-2">
                  <button className="btn flex-1 justify-center" onClick={() => void (async () => { try { const c = await call<string>("export_card"); await copyText(c, "Contact card copied"); } catch (e) { setError(String(e)); } })()}><FiCopy size={15} /> Copy card</button>
                  <button className="btn flex-1 justify-center" onClick={() => { void copyText(snap.userid ?? "", "User ID copied"); }}>Copy user ID</button>
                </div>
                <button className="btn-primary w-full" style={{ padding: "12px 18px", fontSize: 16 }} onClick={() => setShowSetupReplay(false)}>Done</button>
              </>
            )}
            {setupReplayStage < 2 && (
              <button className="btn-ghost justify-center" onClick={() => setShowSetupReplay(false)}>Skip setup</button>
            )}
          </div>
          {errEl}{toastEl}
        </div>
      )}

      {showRackInfo && infoRackState && (
        <div aria-hidden="true" className="fixed inset-0 bg-black/70 fade-in flex items-center justify-center z-50 p-4" onClick={() => setShowRackInfo(false)}>
        <aside role="dialog" aria-modal="true" aria-label="Server info" className="w-[560px] max-w-[96vw] max-h-[88vh] rounded-xl bg-[#1a1a1a] shadow-2xl ring-1 ring-white/[0.06] flex flex-col min-h-0 fade-in" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] shrink-0">
            <span className="font-semibold text-sm">Server info</span>
            <button className="icon-btn !w-8 !h-8" onClick={() => setShowRackInfo(false)} aria-label="Close rack info"><FiX size={16} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 min-h-0">
            <div className="flex flex-col items-center gap-2 py-2">
              <Avatar userid={infoRackState.rack_id} size={84} picB64={rackPicDraft || infoRackState.pic_b64} />
              <h4 className="font-display font-semibold text-[20px] m-0 text-center">{infoRackState.name}</h4>
              <span className="text-[#8a8a8a] text-[13px] text-center">owner {nameOf(infoRackState.owner_userid)}{infoRackState.owner_userid === snap.userid ? " (you)" : ""} · {infoRackState.groups.length} channels · {infoRackState.members.length} members{infoRackState.created_ms ? ` · created ${new Date(infoRackState.created_ms).toLocaleDateString()}` : ""} · revision {infoRackState.revision}</span>
              {infoRackState.description && <p className="text-[#d4d4d4] text-sm m-0 text-center leading-relaxed px-2">{infoRackState.description}</p>}
            </div>
            {!infoRackState.accepted && infoRackState.members.includes(snap.userid ?? "") && (
              <div className="flex gap-2">
                <button className="btn-primary flex-1 justify-center" disabled={busy} onClick={() => void act(async () => { await call("accept_rack", { rackId: infoRackState.rack_id }); }, "Joined server")}>Join server</button>
                <button className="btn flex-1 justify-center" disabled={busy} onClick={() => void act(async () => { await call("leave_rack", { rackId: infoRackState.rack_id }); setShowRackInfo(false); }, "Invite declined")}>Decline</button>
              </div>
            )}
            {infoRackState.owner_userid === snap.userid && (
              <>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Server name</label>
                <div className="flex gap-2">
                  <input aria-label="Server name" className="field flex-1" value={rackNameDraft} onChange={(e) => setRackNameDraft(e.target.value)} />
                  <button className="btn" disabled={!rackNameDraft.trim() || rackNameDraft === infoRackState.name || busy} onClick={() => void act(async () => { await call("rename_rack", { rackId: infoRackState.rack_id, name: rackNameDraft }); }, "Server renamed")}>Save</button>
                </div>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Description</label>
                <textarea className="field" rows={2} aria-label="Server description" placeholder="What is this server about?" value={rackDescDraft} onChange={(e) => setRackDescDraft(e.target.value)} />
                <div className="flex items-center gap-2">
                  <button className="btn !py-1.5 !text-sm" disabled={busy} onClick={() => rackPicInputRef.current?.click()}>Upload picture</button>
                  {rackPicDraft && <span className="text-xs text-[#a3a3a3]">New picture selected</span>}
                  <button className="btn !py-1.5 !text-sm" disabled={busy} onClick={() => void act(async () => { await call("set_rack_profile", { rackId: infoRackState.rack_id, description: rackDescDraft, picB64: rackPicDraft || infoRackState.pic_b64 || "" }); setRackPicDraft(""); }, "Server profile saved")}>Save profile</button>
                </div>
                <input ref={rackPicInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickRackPic(f); e.target.value = ""; }} />
                <button className="btn self-start" disabled={busy} onClick={() => openGroupModalForRack(infoRackState.rack_id)}><FiPlus size={15} /> New channel in server</button>
              </>
            )}
            <label className="text-[13px] font-semibold text-[#d4d4d4] mt-1">Groups</label>
            <div className="flex flex-col gap-0.5">
              {infoRackState.groups.map((rg, gi) => {
                const known = groups.find((g) => g.group_id === rg.group_id);
                const isMember = !!known && known.members.includes(snap.userid ?? "");
                const gu = unreadOf(`group:${rg.group_id}`);
                return (
                  <div key={rg.group_id} className="flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-white/[0.04]">
                    <button className="flex items-center gap-2.5 flex-1 min-w-0 text-left" onClick={() => { if (isMember) void openConv(`group:${rg.group_id}`); else showToast("You're not a member of this group"); }}>
                      <Avatar userid={rg.group_id} size={34} />
                      <span className="flex flex-col min-w-0 flex-1">
                        <span className="text-sm font-semibold truncate">{known?.name ?? rg.name}{infoRackState.default_group_id === rg.group_id && <span className="text-[11px] font-semibold" style={{ color: "var(--accent)" }}> · default</span>}</span>
                        <span className="text-[11px] text-[#a3a3a3]">{known ? `${known.members.length} members` : "Not a member"}{rg.category ? ` · ${rg.category}` : ""}</span>
                      </span>
                      {gu > 0 && <span className="badge-accent min-w-5 h-5 px-1.5 rounded text-[11px] font-semibold flex items-center justify-center shrink-0">{gu}</span>}
                    </button>
                    {infoRackState.owner_userid === snap.userid && (<>
                      <button className="icon-btn !w-8 !h-8 shrink-0" title="Move up" aria-label="Move up" disabled={gi === 0 || busy} onClick={() => void act(async () => { await call("move_group_in_rack", { rackId: infoRackState.rack_id, groupId: rg.group_id, up: true }); })}>↑</button>
                      <button className="icon-btn !w-8 !h-8 shrink-0" title="Move down" aria-label="Move down" disabled={gi === infoRackState.groups.length - 1 || busy} onClick={() => void act(async () => { await call("move_group_in_rack", { rackId: infoRackState.rack_id, groupId: rg.group_id, up: false }); })}>↓</button>
                      <input key={rg.category ?? ""} defaultValue={rg.category ?? ""} placeholder="Category" aria-label="Channel category" className="field !w-24 !py-1 !text-xs shrink-0" onBlur={(e) => { const v = e.target.value.trim(); if (v !== (rg.category ?? "")) void act(async () => { await call("set_group_category", { rackId: infoRackState.rack_id, groupId: rg.group_id, category: v }); }, "Category saved"); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                      <button className="icon-btn !w-8 !h-8 shrink-0" title={infoRackState.default_group_id === rg.group_id ? "Remove as default channel" : "Make default channel"} aria-label="Toggle default channel" style={infoRackState.default_group_id === rg.group_id ? { color: "var(--accent)" } : undefined} onClick={() => void act(async () => { await call("set_default_channel", { rackId: infoRackState.rack_id, groupId: infoRackState.default_group_id === rg.group_id ? "" : rg.group_id }); }, "Default channel updated")}>★</button>
                      {rackRemoveArm === rg.group_id ? (
                        <button className="btn !py-1 !px-2.5 !text-xs !bg-[#5c2323] !text-[#ffb4a8] shrink-0" disabled={busy} onClick={() => void act(async () => { await call("remove_group_from_rack", { rackId: infoRackState.rack_id, groupId: rg.group_id }); setRackRemoveArm(null); }, "Channel removed from server")}>Remove?</button>
                      ) : (
                        <button className="icon-btn !w-8 !h-8 shrink-0 hover:!text-red-300" title="Remove from rack" aria-label="Remove from rack" onClick={() => setRackRemoveArm(rg.group_id)}><FiX size={14} /></button>
                      )}
                    </>)}
                  </div>
                );
              })}
              {infoRackState.groups.length === 0 && <p className="text-[#a3a3a3] text-xs px-1 py-1">No groups in this rack yet{infoRackState.owner_userid === snap.userid ? " — add one below or create a new group." : "."}</p>}
            </div>
            {infoRackState.owner_userid === snap.userid && (
              <>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Add existing group</label>
                <div className="flex flex-col gap-0.5 max-h-36 overflow-y-auto">
                  {groups.filter((g) => g.members.includes(snap.userid ?? "") && !infoRackState.groups.some((rg) => rg.group_id === g.group_id)).map((g) => (
                    <label key={g.group_id} className="flex items-center gap-3 px-2 py-1.5 rounded-md hover:bg-white/[0.04] cursor-pointer select-none">
                      <input type="checkbox" checked={rackGroupSel.includes(g.group_id)} className="w-4 h-4 accent-neutral-300 shrink-0" onChange={(e) => setRackGroupSel((v) => e.target.checked ? [...v, g.group_id] : v.filter((x) => x !== g.group_id))} />
                      <Avatar userid={g.group_id} size={30} />
                      <span className="text-sm font-medium truncate">{g.name}</span>
                    </label>
                  ))}
                </div>
                <button className="btn self-start" disabled={!rackGroupSel.length || busy} onClick={() => void act(async () => { const ids = [...rackGroupSel]; for (const gid of ids) await call("add_group_to_rack", { rackId: infoRackState.rack_id, groupId: gid }); setRackGroupSel([]); }, "Group(s) added to rack")}>Add selected{rackGroupSel.length ? ` (${rackGroupSel.length})` : ""}</button>
              </>
            )}
            <label className="text-[13px] font-semibold text-[#d4d4d4] mt-1">Members</label>
            <div className="flex flex-col gap-0.5">
              {infoRackState.members.map((uid) => (
                <div key={uid} tabIndex={0} role="button" aria-label={`View profile of ${nameOf(uid)}`} className="flex items-center gap-3 px-2 py-1.5 rounded-md hover:bg-white/[0.04] cursor-pointer" onClick={() => { setProfileUser(uid); setModal("profile"); }} onKeyDown={(ev) => { if (ev.target !== ev.currentTarget) return; if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setProfileUser(uid); setModal("profile"); } }}>
                  <Avatar userid={uid} size={36} picB64={picFor(uid)} />
                  <span className="flex flex-col min-w-0 flex-1">
                    <strong className="text-sm font-semibold truncate">{nameOf(uid)}{uid === snap.userid ? " (you)" : ""}</strong>
                    <span className="text-xs text-[#a3a3a3] font-mono truncate">{shortId(uid)}</span>
                  </span>
                  {uid === infoRackState.owner_userid && <span className="text-[11px] font-semibold bg-white/10 rounded px-1.5 py-0.5 shrink-0">owner</span>}
                  {infoRackState.owner_userid === snap.userid && uid !== snap.userid && (rackMemberRemoveArm === uid ? (
                    <button className="btn !py-1 !px-2.5 !text-xs !bg-[#5c2323] !text-[#ffb4a8] shrink-0" disabled={busy} onClick={(e) => { e.stopPropagation(); void act(async () => { await call("remove_rack_member", { rackId: infoRackState.rack_id, userid: uid }); setRackMemberRemoveArm(null); }, "Member removed"); }}>Remove?</button>
                  ) : (
                    <button className="icon-btn !w-8 !h-8 shrink-0 hover:!text-red-300" title="Remove member" aria-label="Remove member" onClick={(e) => { e.stopPropagation(); setRackMemberRemoveArm(uid); }}><FiX size={15} /></button>
                  ))}
                </div>
              ))}
            </div>
            {infoRackState.owner_userid === snap.userid && (
              <>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Add members</label>
                <div className="flex flex-col gap-0.5 max-h-36 overflow-y-auto">
                  {contacts.filter((c) => !infoRackState.members.includes(c.userid)).map((c) => (
                    <label key={c.userid} className="flex items-center gap-3 px-2 py-1.5 rounded-md hover:bg-white/[0.04] cursor-pointer select-none">
                      <input type="checkbox" checked={rackMemberSel.includes(c.userid)} className="w-4 h-4 accent-neutral-300 shrink-0" onChange={(e) => setRackMemberSel((v) => e.target.checked ? [...v, c.userid] : v.filter((x) => x !== c.userid))} />
                      <Avatar name={c.name} userid={c.userid} size={30} picB64={c.pic_b64} />
                      <span className="text-sm font-medium truncate">{c.name || shortId(c.userid)}</span>
                    </label>
                  ))}
                </div>
                <button className="btn self-start" disabled={!rackMemberSel.length || busy} onClick={() => void act(async () => { const ids = [...rackMemberSel]; for (const uid of ids) await call("add_rack_member", { rackId: infoRackState.rack_id, userid: uid }); setRackMemberSel([]); }, "Member(s) added")}>Add selected{rackMemberSel.length ? ` (${rackMemberSel.length})` : ""}</button>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Invite by contact card</label>
                <textarea className="field font-mono !text-xs" rows={3} aria-label="Paste a contact card to invite someone new" placeholder="Paste a contact card to invite someone new" value={rackCardText} onChange={(e) => setRackCardText(e.target.value)} onPaste={pasteCardHandler(setRackCardText)} />
                <button className="btn self-start" disabled={!rackCardText.trim() || busy} onClick={() => void (async () => { try { setBusy(true); const r = await call<{ userid: string }>("add_contact", { card: rackCardText, name: "" }); await call("add_rack_member", { rackId: infoRackState.rack_id, userid: r.userid }); setRackCardText(""); await refresh(); showToast("Member invited"); } catch (e) { setError(String(e)); } finally { setBusy(false); } })()}>Invite from card</button>
                <button className="btn self-start" disabled={busy} onClick={() => void act(async () => { const code = await call<string>("export_invite", { kind: "rack", id: infoRackState.rack_id }); await copyText(code, "Server invite copied"); })}>Copy invite</button>
              </>
            )}
            <button
              className={`btn justify-center mt-1 ${rackLeaveArmed ? "!bg-[#5c2323] !text-[#ffb4a8]" : "!text-[#ff8a7a]"}`}
              disabled={busy}
              onClick={() => {
                if (!rackLeaveArmed) { setRackLeaveArmed(true); return; }
                void act(async () => { await call("leave_rack", { rackId: infoRackState.rack_id }); setShowRackInfo(false); }, "Left server");
              }}
            >
              {rackLeaveArmed ? "Tap again to confirm leave" : "Leave server"}
            </button>
            {infoRackState.owner_userid === snap.userid && (
              <button
                className={`btn justify-center ${rackDeleteArmed ? "!bg-[#5c2323] !text-[#ffb4a8]" : "!text-[#ff8a7a]"}`}
                disabled={busy}
                onClick={() => {
                  if (!rackDeleteArmed) { setRackDeleteArmed(true); return; }
                  void act(async () => { await call("delete_rack", { rackId: infoRackState.rack_id }); setShowRackInfo(false); }, "Server deleted");
                }}
              >
                {rackDeleteArmed ? "Tap again to delete server for everyone" : "Delete server"}
              </button>
            )}
          </div>
        </aside>
        </div>
      )}

      {modal && (
        <div aria-hidden="true" className="fixed inset-0 bg-black/70 fade-in flex items-center justify-center z-50 p-4" onClick={() => { setModal(null); setGroupForRack(null); }}>
          <div role="dialog" aria-modal="true" aria-label={modal === "settings" ? "Settings" : modal === "card" ? "My contact card" : modal === "add" ? "Add a person" : modal === "group" ? "Create group" : modal === "forward" ? "Forward message" : modal === "profile" ? "Profile" : modal === "rack" ? "New server" : modal === "addnode" ? "Add node" : modal === "addhub" ? "Add hub" : modal === "invite" ? "Join by invite" : "Dialog"} className={`${modal === "settings" ? "w-[1080px] h-[760px] overflow-hidden roat-settings" : "w-[480px] overflow-y-auto"} max-w-[96vw] max-h-[94vh] rounded-xl bg-[#1a1a1a] p-6 shadow-2xl ring-1 ring-white/[0.06] flex flex-col gap-3 fade-in`} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-[19px] m-0">
                {modal === "card" ? "My contact card" : modal === "add" ? "Add a person" : modal === "forward" ? "Forward message" : modal === "info" ? "Info" : modal === "group" ? "Create group" : modal === "addnode" ? "Add node" : modal === "addhub" ? "Add hub" : modal === "invite" ? "Join by invite" : modal === "profile" ? "Profile" : modal === "rack" ? "New server" : "Settings"}
              </h3>
              <button className="icon-btn" onClick={() => { setModal(null); setGroupForRack(null); }} aria-label="Close"><FiX size={19} /></button>
            </div>

            {modal === "card" && (
              <>
                <div className="flex justify-center mt-1">
                  <IdentityCard name={snap.display_name?.trim() || "roat user"} userid={snap.userid ?? ""} senderKeyId={snap.sender_key_id} picB64={snap.profile_pic_b64} />
                </div>
                <div className="flex items-center gap-4 justify-center">
                  <div className="bg-white rounded-lg p-2 shrink-0">
                    {snap.userid && (<Suspense fallback={<div className="skeleton w-[176px] h-[176px] rounded-lg" />}><QRCodeLazy value={snap.userid} size={176} bgColor="#ffffff" fgColor="#111111" /></Suspense>)}
                  </div>
                  <p className="text-[#8a8a8a] text-xs m-0 leading-relaxed max-w-[240px]">Scan to compare user IDs out-of-band. The card text below carries your keys.</p>
                </div>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Share the card and the other person adds you. The QR carries your user ID for out-of-band comparison; the card text carries your keys.</p>
                <textarea aria-label="Your contact card" className="field font-mono !text-xs" readOnly value={cardText} rows={6} />
                <div className="flex gap-2">
                  <button className="btn-primary flex-1" onClick={() => { void copyText(cardText, "Contact card copied"); }}>
                    <FiCopy size={15} /> Copy card
                  </button>
                  <button className="btn" onClick={() => { void copyText(snap.userid ?? "", "User ID copied"); }}>
                    Copy user ID
                  </button>
                </div>
              </>
            )}

            {modal === "rack" && (
              <>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">A server organizes your groups like channels. You're the server owner: only you edit the server, its channels list and its members.</p>
                <input className="field" aria-label="Server name" placeholder="Server name" value={rackName} onChange={(e) => setRackName(e.target.value)} autoFocus />
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Members (optional)</label>
                <div className="flex flex-col gap-0.5 max-h-40 overflow-y-auto">
                  {contacts.map((c) => (
                    <label key={c.userid} className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-white/[0.04] cursor-pointer select-none">
                      <input type="checkbox" checked={rackMembers.includes(c.userid)} className="w-4 h-4 accent-neutral-300 shrink-0" onChange={(e) => setRackMembers((v) => e.target.checked ? [...v, c.userid] : v.filter((x) => x !== c.userid))} />
                      <Avatar name={c.name} userid={c.userid} size={34} picB64={c.pic_b64} />
                      <span className="text-sm font-medium truncate">{c.name || shortId(c.userid)}</span>
                    </label>
                  ))}
                  {contacts.length === 0 && <p className="text-[#a3a3a3] text-xs px-1 py-2">Add a person first, then create a rack with them.</p>}
                </div>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Groups to include (optional)</label>
                <div className="flex flex-col gap-0.5 max-h-36 overflow-y-auto">
                  {groups.filter((g) => g.members.includes(snap.userid ?? "")).map((g) => (
                    <label key={g.group_id} className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-white/[0.04] cursor-pointer select-none">
                      <input type="checkbox" checked={rackGroupsSel.includes(g.group_id)} className="w-4 h-4 accent-neutral-300 shrink-0" onChange={(e) => setRackGroupsSel((v) => e.target.checked ? [...v, g.group_id] : v.filter((x) => x !== g.group_id))} />
                      <Avatar name={g.name} userid={g.group_id} size={34} />
                      <span className="text-sm font-medium truncate flex-1">{g.name}</span>
                      {g.owner_userid === snap.userid && <span className="text-[11px] font-semibold bg-white/10 rounded px-1.5 py-0.5">owner</span>}
                    </label>
                  ))}
                  {groups.length === 0 && <p className="text-[#a3a3a3] text-xs px-1 py-2">No groups yet — you can add some later from rack info.</p>}
                </div>
                <button className="btn-primary" disabled={!rackName.trim() || busy} onClick={() => void act(async () => { const r = await call<{ rack_id: string }>("create_rack", { name: rackName.trim(), memberUserids: rackMembers }); for (const gid of rackGroupsSel) { try { await call("add_group_to_rack", { rackId: r.rack_id, groupId: gid }); } catch { /* ignore */ } } setRackName(""); setRackMembers([]); setRackGroupsSel([]); setModal(null); }, "Server created")}>Create server</button>
              </>
            )}

            {modal === "profile" && profileUser && (
              <>
                <div className="flex flex-col items-center gap-2 py-2">
                  <Avatar name={profileName} userid={profileUser} size={92} picB64={profileContact?.pic_b64 ?? profileReq?.pic_b64 ?? profileDetail?.pic_b64} />
                  <h4 className="font-display font-semibold text-[22px] m-0 text-center">{profileName}</h4>
                  {profileContact?.pending && <span className="text-[11px] font-semibold bg-white/10 rounded px-2 py-0.5">friend request sent · pending</span>}
                  {!profileContact && <span className="text-[11px] font-semibold bg-white/10 rounded px-2 py-0.5">not in your contacts yet</span>}
                  <span className="text-[#a3a3a3] text-xs font-mono break-all text-center px-4">{profileUser}</span>
                </div>
                <div className="flex gap-2 justify-center flex-wrap">
                  {profileContact ? (
                    <>
                      <button className="btn-primary" onClick={() => { setModal(null); void openConv(profileUser); }}>Message</button>
                      {profileContact.pending && <button className="btn" onClick={() => void act(async () => { await call("send_friend_request", { toUserid: profileUser }); }, "Friend request sent")}>Resend friend request</button>}
                    </>
                  ) : profileDetail || profileReq ? (
                    <button className="btn-primary" onClick={() => void act(async () => { await call("send_friend_request", { toUserid: profileUser }); }, "Friend request sent")}>Send friend request</button>
                  ) : (
                    <button className="btn-primary" onClick={() => { void copyText(profileUser, "User ID copied"); }}>Copy user ID</button>
                  )}
                  <button className="btn" onClick={() => { void copyText(profileUser, "User ID copied"); }}><FiCopy size={15} /> Copy ID</button>
                </div>
                {profileReq && (
                  <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-2">
                    <p className="font-semibold text-sm m-0">Friend request</p>
                    <p className="text-[#8a8a8a] text-xs m-0 leading-relaxed">They sent you their contact card. Accept to pin their keys and add them as a contact.</p>
                    <div className="flex gap-2">
                      <button className="btn-primary flex-1 justify-center !py-2" disabled={busy} onClick={() => void act(async () => { await call("accept_friend_request", { userid: profileUser }); setModal(null); }, "Friend added")}>Accept request</button>
                      <button className="btn flex-1 justify-center" disabled={busy} onClick={() => void act(async () => { await call("decline_friend_request", { userid: profileUser }); setModal(null); })}>Decline</button>
                    </div>
                  </div>
                )}
                {(profileRecipKey || profileSenderKey) && (
                  <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-2">
                    <p className="flex items-center gap-2 font-semibold text-sm m-0 text-[#d4d4d4]"><FiShield size={16} /> Fingerprints</p>
                    {profileRecipKey && <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Recipient key<br /><span className="text-[#e8e5e0]">{profileRecipKey}</span></p>}
                    {profileSenderKey && <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Signer key<br /><span className="text-[#e8e5e0]">{profileSenderKey}</span></p>}
                    <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Compare these out-of-band to verify this is the right person.</p>
                  </div>
                )}
                {profileGroups.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <p className="text-[13px] font-semibold text-[#d4d4d4] m-0">Shared groups</p>
                    {profileGroups.map((g) => (
                      <button key={g.group_id} className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-white/[0.04] text-left w-full" onClick={() => { setModal(null); void openConv(`group:${g.group_id}`); }}>
                        <Avatar name={g.name} userid={g.group_id} size={36} />
                        <span className="text-sm font-medium truncate flex-1">{g.name}</span>
                        <span className="text-[11px] text-[#8a8a8a]">{g.members.length} members</span>
                      </button>
                    ))}
                  </div>
                )}
                {profileContact && (
                  <div className="flex gap-2">
                    <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_pinned", { conv: profileUser, pinned: !(snap.pinned ?? []).includes(profileUser) }); })}>{(snap.pinned ?? []).includes(profileUser) ? "Unpin chat" : "Pin chat"}</button>
                    <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_archived", { conv: profileUser, archived: !(snap.archived ?? []).includes(profileUser) }); setModal(null); })}>{(snap.archived ?? []).includes(profileUser) ? "Unarchive chat" : "Archive chat"}</button>
                  </div>
                )}
              </>
            )}

            {modal === "add" && (
              <>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Paste a contact card someone shared with you. Their signing key gets pinned, so only their keys can message you.</p>
                <textarea aria-label="Contact card" className="field font-mono !text-xs" placeholder="Paste contact card" value={addCard} onChange={(e) => setAddCard(e.target.value)} onPaste={pasteCardHandler(setAddCard)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && addCard.trim() && !busy) void act(async () => { await call("add_contact", { card: addCard, name: addName }); setAddCard(""); setAddName(""); setModal(null); }, "Person added"); }} rows={6} autoFocus />
                <input aria-label="Name for this contact (optional)" className="field" placeholder="Name for this contact (optional)" value={addName} onChange={(e) => setAddName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && addCard.trim() && !busy) void act(async () => { await call("add_contact", { card: addCard, name: addName }); setAddCard(""); setAddName(""); setModal(null); }, "Person added"); }} />
                <button className="btn-primary" disabled={!addCard.trim() || busy} onClick={() => void act(async () => {
                  await call("add_contact", { card: addCard, name: addName });
                  setAddCard(""); setAddName(""); setModal(null);
                }, "Person added")}>Add person</button>
              </>
            )}

            {modal === "forward" && forwardSrc && (
              <>
                <p className="text-[#8a8a8a] text-sm m-0">Choose where to forward this message.</p>
                <div className="flex flex-col gap-0.5 max-h-72 overflow-y-auto">
                  {[...contacts.map((c) => ({ conv: c.userid, title: c.name || shortId(c.userid), userid: c.userid })),
                    ...groups.filter((g) => g.accepted).map((g) => ({ conv: `group:${g.group_id}`, title: g.name, userid: g.group_id }))].map((dest) => (
                    <button key={dest.conv} className="flex items-center gap-3 px-2.5 py-2 rounded-md hover:bg-white/[0.05] text-left w-full"
                      onClick={() => void act(async () => {
                        await call("forward_msg", { srcConv: forwardSrc.conv, msgId: forwardSrc.id, destConv: dest.conv });
                        setForwardSrc(null); setModal(null);
                      }, "Forwarded")}>
                      <Avatar name={dest.title} userid={dest.userid} size={38} picB64={picFor(dest.userid)} />
                      <strong className="text-sm font-semibold truncate">{dest.title}</strong>
                    </button>
                  ))}
                </div>
              </>
            )}

            {modal === "group" && (
              <>
                <p className="text-sm m-0 leading-relaxed text-[#8a8a8a]">Name your group and pick members. Invites are sent as sealed messages.</p>
                {groupForRack && <p className="text-xs text-[#8a8a8a] m-0">This group will be added to <strong className="text-[#d4d4d4]">{racks.find((r) => r.rack_id === groupForRack)?.name ?? "the rack"}</strong>.</p>}
                <input aria-label="Group name" className="field" placeholder="Group name" value={groupName} onChange={(e) => setGroupName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && groupName.trim() && groupMembers.length > 0 && !busy) void act(async () => { const r = await call<{ group_id: string }>("create_group", { name: groupName, memberUserids: groupMembers }); if (groupForRack) { try { await call("add_group_to_rack", { rackId: groupForRack, groupId: r.group_id }); } catch { /* ignore */ } } setGroupName(""); setGroupMembers([]); setGroupForRack(null); setModal(null); }, "Group created"); }} autoFocus />
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Members</label>
                <div className="flex flex-col gap-0.5 max-h-56 overflow-y-auto">
                  {contacts.map((c) => (
                    <label key={c.userid} className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-white/[0.04] cursor-pointer select-none">
                      <input type="checkbox" checked={groupMembers.includes(c.userid)} className="w-4 h-4 accent-neutral-300 shrink-0" onChange={(e) => setGroupMembers((v) => e.target.checked ? [...v, c.userid] : v.filter((x) => x !== c.userid))} />
                      <Avatar name={c.name} userid={c.userid} size={34} picB64={c.pic_b64} />
                      <span className="text-sm font-medium">{c.name || shortId(c.userid)}</span>
                    </label>
                  ))}
                  {contacts.length === 0 && <p className="text-[#8a8a8a] text-xs px-1 py-2">Add a person first, then create a group with them.</p>}
                </div>
                <button className="btn-primary" disabled={!groupName.trim() || groupMembers.length === 0 || busy} onClick={() => void act(async () => { const r = await call<{ group_id: string }>("create_group", { name: groupName, memberUserids: groupMembers }); if (groupForRack) { try { await call("add_group_to_rack", { rackId: groupForRack, groupId: r.group_id }); } catch { /* ignore */ } } setGroupName(""); setGroupMembers([]); setGroupForRack(null); setModal(null); }, "Group created")}>Create group</button>
                {contacts.length > 0 && groupMembers.length === 0 && <p className="text-[#a3a3a3] text-xs m-0">Pick at least one member.</p>}
              </>
            )}

            {modal === "invite" && (
              <>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Paste a group or server invite someone shared with you. It carries the owner-signed invite plus relay nodes — joining adds those nodes to your roat and joins you. This only works if the owner already added you as a member.</p>
                <textarea aria-label="Invite code" className="field font-mono !text-xs" rows={6} placeholder="Paste group or server invite code" value={inviteText} onChange={(e) => { setInviteText(e.target.value); setInvitePreview(null); }} autoFocus />
                {invitePreview && (
                  <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2.5">
                      <Avatar userid={invitePreview.id} size={36} />
                      <div className="min-w-0">
                        <strong className="text-sm block truncate">{invitePreview.name}</strong>
                        <span className="text-xs text-[#a3a3a3]">{invitePreview.kind === "rack" ? "Server" : "Group"} · {invitePreview.member_count} members · owner {invitePreview.owner_name || shortId(invitePreview.owner_userid)}</span>
                      </div>
                    </div>
                    {invitePreview.nodes.length > 0 && (
                      <p className="text-xs text-[#a3a3a3] m-0 break-all">Nodes added: {invitePreview.nodes.join(", ")}</p>
                    )}
                    {invitePreview.accepted && <p className="text-xs text-[#a3a3a3] m-0">You already joined this {invitePreview.kind === "rack" ? "server" : "group"}.</p>}
                  </div>
                )}
                {!invitePreview && (
                  <button className="btn-primary" disabled={!inviteText.trim() || busy} onClick={() => void act(async () => { setInvitePreview(await call<InvitePreview>("preview_invite", { code: inviteText.trim() })); })}>Preview invite</button>
                )}
                {invitePreview && (
                  <button className="btn-primary" disabled={busy} onClick={() => void act(async () => {
                    const r = await call<{ preview: InvitePreview; nodes_added: string[] }>("redeem_invite", { code: inviteText.trim() });
                    if (r.preview.kind === "rack") await call("accept_rack", { rackId: r.preview.id });
                    else await call("accept_group", { groupId: r.preview.id });
                    setInviteText(""); setInvitePreview(null); setModal(null);
                  }, invitePreview.kind === "rack" ? "Joined server" : "Joined group")}>Join{invitePreview.nodes.length ? " and add nodes" : ""}</button>
                )}
              </>
            )}

            {modal === "addnode" && (
              <>
                <p className="text-sm m-0 leading-relaxed text-[#8a8a8a]">Add a relay node by address. It will store sealed mailboxes for you and your contacts.</p>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Node address (host:port or https://…)</label>
                <input className="field font-mono !text-[13px]" aria-label="Relay node address" placeholder="203.0.113.7:4001 or https://relay.example.workers.dev" value={nodeAddrInput} onChange={(e) => setNodeAddrInput(e.target.value)} autoFocus />
                <button className="btn-primary" disabled={!nodeAddrInput.trim() || busy} onClick={() => void act(async () => { await call("set_relays", { addrsCsv: [...(snap.nodes ?? []), nodeAddrInput.trim()].join(",") }); setNodeAddrInput(""); setModal(null); }, "Node added")}>Add node</button>
              </>
            )}
            {modal === "addhub" && (
              <>
                <p className="text-sm m-0 leading-relaxed text-[#8a8a8a]">Add a hub directory by address and fingerprint. The hub must prove its key on every reply.</p>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Hub address (host:port)</label>
                <input className="field font-mono !text-[13px]" aria-label="Hub address" placeholder="hub.example:4002" value={hubAddrInput} onChange={(e) => setHubAddrInput(e.target.value)} autoFocus />
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Fingerprint</label>
                <input className="field font-mono !text-[13px]" aria-label="Hub pubkey fingerprint (recommended)" placeholder="Hub pubkey fingerprint (recommended)" value={hubFpInput} onChange={(e) => setHubFpInput(e.target.value)} />
                <p className="text-[#a3a3a3] text-xs m-0">Shown as hub_id in the hub log. Leave empty to accept any hub key (less safe).</p>
                <button className="btn-primary" disabled={!hubAddrInput.trim() || busy} onClick={() => void act(async () => { const entry = hubFpInput.trim() ? `${hubAddrInput.trim()}@${hubFpInput.trim()}` : hubAddrInput.trim(); await call("set_hubs", { csv: [...(snap.hubs ?? []), entry].join(",") }); setHubAddrInput(""); setHubFpInput(""); setModal(null); }, "Hub added, directory refreshed")}>Save hub</button>
              </>
            )}
            {modal === "settings" && (
                <div className="roat-settings-body flex gap-5 flex-1 min-h-0">
                <div className="roat-settings-nav w-56 shrink-0 flex flex-col gap-1 overflow-y-auto min-h-0 pr-1 pb-2">
                <div className="relative mb-3 sticky top-0 z-10 sidebar-search pb-2">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a3a3a3] pointer-events-none"><FiSearch size={14} /></span>
                  <input aria-label="Search settings" autoFocus className="field !bg-[#262626]" style={{ paddingLeft: 34 }} placeholder="Search settings..." value={settingsSearch} onChange={(e) => setSettingsSearch(e.target.value)} />
                </div>
                {SETTINGS_GROUPS.map((group) => {
                  const items = group.items.filter((it) => settingsMatches(it, settingsSearch));
                  if (!items.length) return null;
                  return (
                    <div key={group.label} className="flex flex-col gap-0.5 mb-3">
                      <span className="text-[11px] font-semibold text-[#a3a3a3] px-2.5 pb-1">{group.label}</span>
                      {items.map((item) => { const Icon = item.icon; return (
                        <button key={item.id} onClick={() => setSettingsTab(item.id)} className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm w-full text-left transition-colors ${settingsTab === item.id ? "bg-[#262626] text-white font-semibold" : "text-[#8a8a8a] hover:bg-white/[0.04] hover:text-white"}`}><Icon size={16} />{item.label}</button>
                      ); })}
                    </div>
                  );
                })}
                {settingsSearch.trim() && !SETTINGS_GROUPS.some((g) => g.items.some((it) => settingsMatches(it, settingsSearch))) && (
                  <p className="text-[#a3a3a3] text-xs px-2.5 leading-relaxed">No settings match “{settingsSearch}”. Try “relay”, “backup” or “PIN”.</p>
                )}
              </div>
              <div key={settingsTab} className="roat-settings-content flex-1 min-w-0 flex flex-col gap-3 overflow-y-auto min-h-0 pr-1 pb-1 fade-in">
                <div className="shrink-0">
                  <h4 className="font-display font-semibold text-[20px] m-0">{SETTINGS_META[settingsTab].title}</h4>
                  <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">{SETTINGS_META[settingsTab].desc}</p>
                </div>
                <div className="bg-[#262626] rounded-lg p-4 flex flex-col gap-3 ring-1 ring-white/[0.05]">
                {settingsTab === "general" && (<>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Display name</label>
                <input className="field" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} aria-label="Your name" placeholder="Your name" />
                <button className="btn self-start" disabled={busy} onClick={() => void act(async () => { await call("set_display_name", { name: nameDraft }); }, "Name saved")}>Save name</button>
                <div className="h-px bg-white/[0.06]" />
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Profile picture</label>
                <div className="flex items-center gap-4">
                  <Avatar name={snap.display_name || "You"} userid={snap.userid ?? "you"} size={64} picB64={snap.profile_pic_b64} />
                  <div className="flex flex-col gap-2 min-w-0">
                    <p className="text-xs text-[#a3a3a3] m-0 leading-relaxed">Shown to people who have your card. Without one, your generated 12×12 picture is used.</p>
                    <div className="flex gap-2">
                      <button className="btn !py-1.5 !text-sm" onClick={() => profilePicInputRef.current?.click()}><FiUpload size={14} /> Upload photo</button>
                      {snap.profile_pic_b64 && <button className="btn !py-1.5 !text-sm !text-[#ff8a7a]" disabled={busy} onClick={() => void act(async () => { await call("set_profile_pic", { picB64: "" }); }, "Profile picture removed")}>Remove</button>}
                    </div>
                  </div>
                </div>
                <input ref={profilePicInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadProfilePic(f); e.target.value = ""; }} />
                <label className="text-[13px] font-semibold text-[#d4d4d4] mt-2">Your user ID</label>
                <p className="font-mono text-xs break-all m-0 bg-[#111111] rounded-md px-3.5 py-3">{snap.userid}</p>
                <button className="btn self-start" onClick={() => void act(async () => { setCardText(await call<string>("export_card")); setModal("card"); })}><FiCopy size={15} /> Share my contact card</button>
                </>)}

                {settingsTab === "network" && (<>
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Relay nodes</label>
                <p className="text-[#a3a3a3] text-xs m-0">Nodes store your sealed mailboxes. Clients deposit to up to 3 replicas picked by recipient hash.</p>
                <div className="grid grid-cols-2 gap-2">
                  {(snap.nodes ?? []).map((addr) => {
                    const st = (snap.node_status ?? []).find((n) => n.addr === addr);
                    const dotCls = st?.state === "ok" ? "bg-[#3dd68c]" : st?.state === "err" ? "bg-[#ff8a7a]" : "bg-[#8a8a8a]/40";
                    const dotTitle = st?.state === "ok" ? `Reachable${st.at_ms ? ` · checked ${new Date(st.at_ms).toLocaleTimeString()}` : ""}` : st?.state === "err" ? `Unreachable: ${st.error ?? "unknown error"}` : "Not checked yet";
                    return (
                    <div key={addr} className="bg-[#1a1a1a] rounded-md p-3 flex flex-col gap-1.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-3 h-3 rounded-[4px] shrink-0 ${dotCls}`} title={dotTitle} aria-label={dotTitle} />
                        <span className="text-[11px] font-semibold tracking-wide bg-white/10 rounded px-1.5 py-0.5">NODE</span>
                        <span className="flex-1" />
                        <button className="icon-btn !w-6 !h-6" title="Copy node address" aria-label="Copy node address" onClick={() => void copyText(addr, "Node address copied")}><FiCopy size={12} /></button>
                        {nodeRemoveArm === addr ? (
                          <button className="btn !py-0.5 !px-2 !text-[11px] !bg-[#5c2323] !text-[#ffb4a8] shrink-0" onClick={() => { setNodeRemoveArm(null); void act(async () => { await call("set_relays", { addrsCsv: (snap.nodes ?? []).filter((a) => a !== addr).join(",") }); }); }}>Remove?</button>
                        ) : (
                          <button className="icon-btn !w-6 !h-6" title="Remove node" aria-label="Remove node" onClick={() => setNodeRemoveArm(addr)}><FiX size={13} /></button>
                        )}
                      </div>
                      <span className="font-mono text-xs break-all">{addr}</span>
                      <span className={`text-[11px] ${st?.state === "ok" ? "text-[#3dd68c]" : st?.state === "err" ? "text-[#ff8a7a]" : "text-[#8a8a8a]"}`}>{dotTitle}</span>
                    </div>
                    );
                  })}
                  <button className="border border-dashed border-white/[0.12] rounded-md p-3 flex items-center justify-center gap-2 text-sm text-[#8a8a8a] hover:text-white hover:border-white/25 transition-colors min-h-[64px]" onClick={() => setModal("addnode")}><FiPlus size={15} /> Add node</button>
                </div>
                {(snap.nodes?.length ?? 0) === 0 && <p className="text-[#8a8a8a] text-xs m-0">No relays configured. Add a node or a hub below.</p>}
                <div className="flex gap-2">
                  <button className="btn" disabled={busy} onClick={() => void act(async () => { await call("poll_now"); }, "Mailbox checked")}><FiRefreshCw size={15} /> Poll mailbox now</button>
                  <button className="btn" disabled={busy} onClick={() => void act(async () => { await call("refresh_directory"); }, "Directory refreshed")}>Refresh directory</button>
                </div>

                <label className="text-[13px] font-semibold text-[#d4d4d4] mt-2">Hubs (directory)</label>
                <p className="text-[#a3a3a3] text-xs m-0">Hubs list live relay nodes by signed heartbeat directory. They never see your messages.</p>
                <div className="grid grid-cols-2 gap-2">
                  {(snap.hubs ?? []).map((h) => {
                    const [addr, fp] = h.split("@");
                    return (
                      <div key={h} className="bg-[#1a1a1a] rounded-md p-3 flex flex-col gap-1.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold tracking-wide bg-white/10 rounded px-1.5 py-0.5">HUB</span>
                          <span className="flex-1" />
                          <button className="icon-btn !w-6 !h-6" title="Copy hub address + fingerprint" aria-label="Copy hub address + fingerprint" onClick={() => void copyText(h, "Hub copied")}><FiCopy size={12} /></button>
                          {nodeRemoveArm === `hub:${h}` ? (
                            <button className="btn !py-0.5 !px-2 !text-[11px] !bg-[#5c2323] !text-[#ffb4a8] shrink-0" onClick={() => { setNodeRemoveArm(null); void act(async () => { await call("set_hubs", { csv: (snap.hubs ?? []).filter((x) => x !== h).join(",") }); }); }}>Remove?</button>
                          ) : (
                            <button className="icon-btn !w-6 !h-6" title="Remove hub" aria-label="Remove hub" onClick={() => setNodeRemoveArm(`hub:${h}`)}><FiX size={13} /></button>
                          )}
                        </div>
                        <span className="font-mono text-xs break-all">{addr}</span>
                        {fp && <span className="font-mono text-[11px] text-[#a3a3a3] truncate" title={fp}>fp {fp.slice(0, 12)}...</span>}
                      </div>
                    );
                  })}
                  <button className="border border-dashed border-white/[0.12] rounded-md p-3 flex items-center justify-center gap-2 text-sm text-[#8a8a8a] hover:text-white hover:border-white/25 transition-colors min-h-[64px]" onClick={() => setModal("addhub")}><FiPlus size={15} /> Add hub</button>
                </div>

                {(snap.discovered?.length ?? 0) > 0 && (<>
                <label className="text-[13px] font-semibold text-[#d4d4d4] mt-2">Discovered via hubs</label>
                <p className="text-[#a3a3a3] text-xs m-0">Live nodes from hub directories. Add one to pin it as your relay.</p>
                <div className="grid grid-cols-2 gap-2">
                  {snap.discovered!.map((d) => {
                    const added = (snap.nodes ?? []).includes(d.addr);
                    return (
                      <div key={d.addr + d.type} className="bg-[#1a1a1a] rounded-md p-3 flex flex-col gap-1.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold tracking-wide bg-white/10 rounded px-1.5 py-0.5">{d.type.toUpperCase()}</span>
                          <span className="flex-1" />
                          <span className="text-[11px] text-[#a3a3a3]">{d.capacity} slots{d.region ? ` - ${d.region}` : ""}</span>
                        </div>
                        <span className="font-mono text-xs break-all">{d.addr}</span>
                        {added ? (
                          <span className="text-xs text-[#8a8a8a]">Added</span>
                        ) : (
                          <button className="btn self-start !py-1 !px-2.5 !text-xs" onClick={() => void act(async () => { await call("set_relays", { addrsCsv: [...(snap.nodes ?? []), d.addr].join(",") }); }, "Node added")}><FiPlus size={13} /> Add</button>
                        )}
                      </div>
                    );
                  })}
                </div>
                </>)}
                </>)}
                {settingsTab === "appearance" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Theme</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Dark or light interface</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["dark", "Dark"], ["light", "Light"], ["amoled", "AMOLED"], ["system", "System"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setTheme(v)} className={`px-3.5 py-1.5 rounded text-sm font-semibold transition-colors ${theme === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Text size</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Scales text across the app</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["15px", "Small"], ["16px", "Default"], ["17px", "Large"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setFontSize(v)} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${fontSize === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Chat layout</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Normal bubbles, or one-way Discord-style list</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["normal", "Normal"], ["oneway", "One-way"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setChatLayout(v)} className={`px-3.5 py-1.5 rounded text-sm font-semibold transition-colors ${chatLayout === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Bubble shape</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Corner style for chat bubbles</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["rounded", "Rounded"], ["sharp", "Sharp"], ["pill", "Pill"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setBubbleShape(v)} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${bubbleShape === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Reading column</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Message width on wide windows</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["narrow", "Narrow"], ["default", "Default"], ["wide", "Wide"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setChatWidth(v)} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${chatWidth === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Discord layout preset</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Icon rail + one-way messages</p></div>
                  <button className="btn !py-1.5 !text-sm shrink-0" onClick={() => { setChatLayout("oneway"); setSidebarWidth(72); sidebarWidthRef.current = 72; try { localStorage.setItem("roat_sidebar_width", "72"); } catch { /* ignore */ } }}>Apply preset</button>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Font</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Interface typeface</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0 flex-wrap justify-end">
                    {FONT_OPTIONS.map((f) => (
                      <button key={f.id} onClick={() => setFontId(f.id)} style={{ fontFamily: f.stack }} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${fontId === f.id ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{f.name}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Background image</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Photo/PNG behind the app (chat area)</p></div>
                  <div className="flex gap-2 shrink-0">
                    <button className="btn !py-1.5 !text-sm" onClick={() => bgInputRef.current?.click()}>Upload</button>
                    {bgImage && <button className="btn !py-1.5 !text-sm !text-[#ff8a7a]" onClick={() => { setBgImage(""); try { localStorage.removeItem("roat_bg_image"); } catch { /* ignore */ } }}>Remove</button>}
                  </div>
                </div>
                <input ref={bgInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadBgImage(f); e.target.value = ""; }} />
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Low-end mode</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Disables animations/effects on weaker devices (auto-on for ≤2-core devices)</p></div>
                  <Toggle on={lowEnd} onChange={setLowEnd} label="Low-end mode" />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Accent color</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Primary buttons, badges and your bubbles</p></div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    {ACCENT_PRESETS.map((p) => (
                      <button key={p.id} title={p.name} aria-label={p.name} onClick={() => { setAccentPresetId(p.id); setAccentCustom(""); }} className={`w-8 h-8 rounded-full ${!accentCustom && accentPresetId === p.id ? "ring-2 ring-white/70 ring-offset-2 ring-offset-[#262626]" : ""}`} style={{ background: p.accent }} />
                    ))}
                    <input type="color" title="Custom accent" aria-label="Custom accent" value={accentCustom || "#38bdf8"} onChange={(e) => setAccentCustom(e.target.value)} className="w-8 h-8 rounded-full cursor-pointer bg-transparent border border-white/20 p-0.5" />
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Appearance code</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Share theme, accent, wallpaper and layout as one code</p></div>
                </div>
                <div className="flex gap-2">
                  <button className="btn !py-1.5 !text-sm shrink-0" onClick={exportAppearance}>Copy code</button>
                  <input className="field font-mono !text-xs flex-1 min-w-0" aria-label="Paste a code to import" placeholder="Paste a code to import" value={appearanceCode} onChange={(e) => setAppearanceCode(e.target.value)} />
                  <button className="btn !py-1.5 !text-sm shrink-0" disabled={!appearanceCode.trim()} onClick={importAppearance}>Import</button>
                </div>
                </>)}
                {settingsTab === "notifications" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Enable notifications</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Desktop alerts for incoming messages and friend requests</p></div>
                  <Toggle on={notifEnabled} onChange={setNotifEnabled} label="Enable notifications" />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Show message previews</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Include message text in alerts (off = generic “New message”)</p></div>
                  <Toggle on={notifPreview} onChange={setNotifPreview} label="Show message previews" />
                </div>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Notification sound</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Soft pop when a message arrives</p></div>
                  <Toggle on={notifSound} onChange={setNotifSound} label="Notification sound" />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Notifications are skipped while you're viewing that chat with roat focused. @mentions are flagged in the alert.</p>
                <button className="btn self-start" onClick={() => void fireNotify("roat", "Notifications are working")}>Send test notification</button>
                </>)}
                {settingsTab === "gifs" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Enable GIF picker</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Adds a GIF button to the composer</p></div>
                  <Toggle on={gifEnabled} onChange={setGifEnabled} label="Enable GIF picker" />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Provider</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Where GIF searches go</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["giphy", "GIPHY"], ["klippy", "Klippy"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setGifProvider(v)} className={`px-3.5 py-1.5 rounded text-sm font-semibold transition-colors ${gifProvider === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <label className="text-[13px] font-semibold text-[#d4d4d4]">API key</label>
                <input className="field font-mono !text-[13px]" type="password" autoComplete="off" aria-label="GIF API key" placeholder={gifProvider === "klippy" ? "Klippy API key" : "GIPHY API key"} value={gifApiKey} onChange={(e) => setGifApiKey(e.target.value)} />
                <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">
                  Stored only on this device and sent only to {gifProvider === "klippy" ? "Klippy" : "GIPHY"} when you search. Get a free key:{" "}
                  <a href="https://developers.giphy.com" target="_blank" rel="noreferrer noopener" className="md-link">GIPHY</a>
                  {" · "}
                  <a href="https://www.klippy.com/api" target="_blank" rel="noreferrer noopener" className="md-link">Klippy</a>
                </p>
                <div className="flex gap-2 items-center">
                  <button className="btn" disabled={!gifApiKey || gifTesting} onClick={() => void testGifKey()}>{gifTesting ? "Testing..." : "Test connection"}</button>
                  {gifTestMsg && <span className="text-xs text-[#8a8a8a]">{gifTestMsg}</span>}
                </div>
                <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">GIFs are sent as links and preview inline in the chat — no download, no size limit. Favorites below work without any API key.</p>
                <div className="h-px bg-white/[0.06]" />
                <label className="text-[13px] font-semibold text-[#d4d4d4]">Favorite GIFs</label>
                <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Saved on this device — usable in the picker anytime, no API key needed. Star a search result to save it here, or add a direct GIF/image URL:</p>
                <div className="flex gap-2">
                  <input className="field font-mono !text-xs flex-1 min-w-0" aria-label="Favorite GIF URL" placeholder="https://…/fun.gif" value={favGifUrl} onChange={(e) => setFavGifUrl(e.target.value)} />
                  <button className="btn !py-1.5 !text-sm shrink-0" disabled={!favGifUrl.trim()} onClick={() => { const u = favGifUrl.trim(); if (mediaKind(u) !== "image") { showToast("Paste a direct GIF/image URL"); return; } toggleFavGif({ full: u, preview: u, title: "Favorite" }); setFavGifUrl(""); showToast("Saved to favorites"); }}>Add</button>
                </div>
                {favGifs.length > 0 && (
                  <div className="grid grid-cols-4 gap-2">
                    {favGifs.map((g) => (
                      <div key={g.full} className="relative group/fav">
                        <img src={g.preview} alt={g.title} className="w-full aspect-video object-cover rounded-md block" loading="lazy" />
                        <button className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white text-xs flex items-center justify-center opacity-0 group-hover/fav:opacity-100 focus-visible:opacity-100 transition-opacity" title="Remove favorite" aria-label="Remove favorite GIF" onClick={() => toggleFavGif(g)}>✕</button>
                      </div>
                    ))}
                  </div>
                )}
                </>)}
                {settingsTab === "chats" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Chat wallpaper</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Pattern behind messages</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0 flex-wrap justify-end">
                    {([["dots", "Dots"], ["grid", "Grid"], ["matrix", "Matrix"], ["gradient", "Gradient"], ["none", "None"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setWallpaperPattern(v)} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${wallpaperPattern === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Chat background</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Custom color behind messages (off = theme default)</p></div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input type="color" title="Chat background color" aria-label="Chat background color" value={chatBg || "#1a1a1a"} onChange={(e) => setChatBg(e.target.value)} className="w-9 h-9 rounded-md cursor-pointer bg-transparent border border-white/15 p-0.5" />
                    {chatBg && <button className="btn !py-1 !px-2.5 !text-xs" onClick={() => setChatBg("")}>Reset</button>}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Compact density</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Tighter chat list and bubbles</p></div>
                  <Toggle on={densityCompact} onChange={setDensityCompact} label="Compact density" />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Delivery status</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Ticks and Sent/Delivered/Read labels on your messages</p></div>
                  <Toggle on={showStatus} onChange={setShowStatus} label="Delivery status" />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Hide message previews</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Privacy: incoming previews in the chat list show “Message hidden”</p></div>
                  <Toggle on={hidePreviews} onChange={setHidePreviews} label="Hide message previews" />
                </div>
                </>)}
                {settingsTab === "lock" && (<>
                <label className="text-[13px] font-semibold text-[#d4d4d4] mt-2">App lock</label>
                <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Optional PIN for this device screen only. Your identity stays sealed by your recovery phrase underneath, and this device still unlocks automatically after a restart until the PIN was enabled.</p>
                {!snap.lock_enabled ? (
                  <>
                    <input className="field" type="password" aria-label="New PIN" placeholder="New PIN (4+ characters)" value={pinNew} onChange={(e) => setPinNew(e.target.value)} />
                    <input className="field" type="password" aria-label="Repeat PIN" placeholder="Repeat PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value)} />
                    <button className="btn self-start" disabled={busy || pinNew.length < 4 || pinNew !== pinConfirm}
                      onClick={() => void act(async () => { await call("set_lock_pin", { pin: pinNew, currentPin: null }); setPinNew(""); setPinConfirm(""); }, "App lock enabled")}>Enable app lock</button>
                  </>
                ) : (
                  <>
                    <input className="field" type="password" aria-label="Current PIN" placeholder="Current PIN" value={pinCurrent} onChange={(e) => setPinCurrent(e.target.value)} />
                    <input className="field" type="password" aria-label="New PIN" placeholder="New PIN (leave blank to keep)" value={pinNew} onChange={(e) => setPinNew(e.target.value)} />
                    <input className="field" type="password" aria-label="Repeat new PIN" placeholder="Repeat new PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value)} />
                    <div className="flex gap-2">
                      <button className="btn" disabled={busy || pinNew.length < 4 || pinNew !== pinConfirm}
                        onClick={() => void act(async () => { await call("set_lock_pin", { pin: pinNew, currentPin: pinCurrent }); setPinNew(""); setPinConfirm(""); setPinCurrent(""); }, "PIN changed")}>Change PIN</button>
                      <button className="btn !text-[#ff8a7a]" disabled={busy || !pinCurrent}
                        onClick={() => void act(async () => { await call("remove_lock_pin", { currentPin: pinCurrent }); setPinCurrent(""); }, "App lock removed")}>Remove lock</button>
                    </div>
                    <label className="text-[13px] font-semibold text-[#d4d4d4]">Auto-lock after inactivity</label>
                    <select aria-label="Auto-lock after inactivity" className="field" style={{ colorScheme: resolvedTheme === "light" ? "light" : "dark" }} value={String(snap.lock_timeout_sec ?? 0)}
                      onChange={(e) => void act(async () => { await call("set_lock_timeout", { sec: Number(e.target.value) }); })}>
                      <option value="0">Never</option>
                      <option value="60">1 minute</option>
                      <option value="300">5 minutes</option>
                      <option value="900">15 minutes</option>
                      <option value="3600">1 hour</option>
                    </select>
                  </>
                )}

                </>)}
                {settingsTab === "advanced" && (<>
                <label className="text-[13px] font-semibold text-[#d4d4d4] mt-2">Advanced</label>
                <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-3">
                  <p className="font-semibold text-sm m-0">First-time setup</p>
                  <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Replay the welcome flow: theme, accent, wallpaper, font, network nodes/hubs, and your identity card.</p>
                  <button className="btn self-start" onClick={openSetupReplay}>Open first-time setup</button>
                  <div className="h-px bg-white/10 my-1" />
                  <p className="font-semibold text-sm m-0">Backup</p>
                  <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Export your encrypted state file to Downloads. Keep it with your recovery phrase: the backup alone cannot unlock without it.</p>
                  <button className="btn self-start" disabled={busy} onClick={() => void act(async () => { const r = await call<{ path: string }>("export_state_backup"); showToast(`Backup saved: ${r.path}`); })}>Export backup</button>
                  <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Import a backup replaces this device's current account state. Afterwards unlock with the recovery phrase for that backup.</p>
                  <input ref={importInputRef} type="file" accept=".sealed,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; setImportName(f.name); setImportArmed(false); const r = new FileReader(); r.onload = () => setImportText(String(r.result ?? "")); r.readAsText(f); e.target.value = ""; }} />
                  <div className="flex gap-2 items-center">
                    <button className="btn" onClick={() => importInputRef.current?.click()}>Choose backup file</button>
                    {importName && <span className="text-xs text-[#8a8a8a] font-mono truncate">{importName}</span>}
                  </div>
                  <button className="btn self-start !text-[#ff8a7a]" disabled={busy || !importText} onClick={() => { if (!importArmed) { setImportArmed(true); showToast("Tap Import again to replace current account state"); return; } void act(async () => { await call("import_state_backup", { content: importText }); setImportText(""); setImportName(""); setImportArmed(false); setSelected(""); }); }}>
                    {importArmed ? "Tap again to import backup" : "Import backup"}
                  </button>
                  <div className="h-px bg-white/10 my-1" />
                  <p className="font-semibold text-sm m-0 text-[#ff8a7a]">Forget account</p>
                  <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">Removes your identity, chats and device key from this device only. The same recovery phrase can restore the identity anywhere else.</p>
                  {resetButton}
                </div>
                </>)}
                {settingsTab === "about" && (<>
                <div className="flex flex-col items-center gap-3 py-4">
                  <img src="/logo.png" alt="roat logo" className="w-20 h-20 rounded-md shadow-lg select-none" />
                  <p className="font-display font-semibold text-[26px] m-0">roat</p>
                  <p className="text-[#8a8a8a] text-sm text-center m-0 max-w-[340px] leading-relaxed">Seed-only decentralized messenger with xsro-sealed messages and relay mailboxes. Version {appVersion || "0.1.0"}</p>
                  <p className="text-[#8a8a8a] text-[11px] m-0">Interface designed with LavUIX</p>
                  <button className="btn !py-1.5 !text-sm" onClick={() => void copyText(diagnosticsText(), "Diagnostics copied")}>Copy diagnostics</button>
                  <p className="text-[#8a8a8a] text-[11px] m-0 text-center max-w-[340px]">Version, relay/hub status and counts only — never your phrase, keys or messages.</p>
                </div>
                </>)}
                {settingsTab === "updates" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Automatic update checks</p><p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Check GitHub releases on launch and install new versions automatically (app restarts itself)</p></div>
                  <Toggle on={autoUpdate} onChange={setAutoUpdate} label="Automatic update checks" />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <p className="text-sm m-0">Current version <span className="font-mono font-semibold">{appVersion || "..."}</span></p>
                <div className="flex gap-2 items-center">
                  <button className="btn" disabled={updChecking} onClick={() => void runUpdateCheck(true)}><FiRefreshCw size={15} /> {updChecking ? "Checking..." : "Check now"}</button>
                  {updCurrent && !updInfo && <span className="text-xs text-[#3dd68c] font-semibold">You're on the latest version</span>}
                </div>
                {updError && <p className="text-[#ff8a7a] text-sm m-0">{updError}</p>}
                {updInfo && (
                  <div className="bg-[#1a1a1a] rounded-md p-4 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm m-0">Version {updInfo.tag} is available</p>
                      <p className="text-[#a3a3a3] text-xs m-0 mt-0.5">Downloaded, installed and restarted automatically.</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <button className="btn-primary" style={{ padding: "8px 14px" }} disabled={updBusy} onClick={() => void performUpdate()}>{updBusy ? "Updating…" : "Update now"}</button>
                      <button className="text-[11px] text-[#a3a3a3] hover:text-white underline underline-offset-2" onClick={() => void call("open_external", { url: updInfo.url }).catch(() => undefined)}>Download manually instead</button>
                    </div>
                  </div>
                )}
                </>)}
                {settingsTab === "security" && (<>
                <div className="bg-[#111111] rounded-md p-4 mt-2 flex flex-col gap-2">
                  <p className="flex items-center gap-2 font-semibold text-sm m-0 text-[#d4d4d4]"><FiShield size={16} /> Security</p>
                  <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Recipient key<br /><span className="text-[#e8e5e0]">{snap.recipient_key_id}</span></p>
                  <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Signer key<br /><span className="text-[#e8e5e0]">{snap.sender_key_id}</span></p>
                  <p className="text-[#a3a3a3] text-xs m-0 leading-relaxed">There is no forward secrecy in the xsro envelope yet, so recorded messages decrypt if a recipient key leaks. This device stays unlocked with an encrypted device key stored only here; delete device.key in the app data folder to require the phrase again.</p>
                  <p className="text-[#8a8a8a] text-[11px] m-0">Interface designed with LavUIX</p>
                </div>

                <button className="btn self-start !text-[#ff8a7a]" onClick={() => void act(async () => {
                  if (snap.lock_enabled) {
                    await call("lock_ui");
                  } else {
                    await call("lock_cmd");
                    setSelected("");
                  }
                  setModal(null);
                })}>
                  <FiLock size={15} /> Lock roat
                </button>
                <button className="btn self-start" onClick={() => void act(async () => { await call("delete_device_key"); }, "Next launch will require your recovery phrase")}>Require recovery phrase on next launch</button>
                </>)}
                </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}


      {ctxMenu && (
        <>
          <div aria-hidden="true" className="fixed inset-0 z-40" onClick={() => setCtxMenu(null)} onContextMenu={(e) => { e.preventDefault(); setCtxMenu(null); }} />
          <div role="dialog" aria-modal="true" aria-label={ctxMenu.kind === "msg" ? "Message actions" : "Chat actions"} className="fixed z-50 w-[224px] bg-[#242424] rounded-md shadow-2xl ring-1 ring-white/10 p-1.5 flex flex-col fade-in" style={{ left: Math.min(ctxMenu.x, window.innerWidth - 236), top: Math.min(ctxMenu.y, window.innerHeight - 360) }}>
            {ctxMenu.kind === "msg" && ctxMenu.msg && (<>
              <div className="flex flex-wrap items-center justify-center gap-1 py-1.5 border-b border-white/[0.06] mb-1">
                {REACTIONS.map((em) => (
                  <button key={em} className="text-xl rounded px-1 hover:bg-white/10 transition-colors" disabled={reactionBusy} onClick={() => { void toggleReaction(ctxMenu.conv, ctxMenu.msg!, em); setCtxMenu(null); }}>{em}</button>
                ))}
              </div>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setReplyMsg(ctxMenu.msg!); setEditMsg(null); setCtxMenu(null); composerRef.current?.focus(); }}><FiCornerUpLeft size={15} /> Reply</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setForwardSrc({ conv: ctxMenu.conv, id: ctxMenu.msg!.id }); setModal("forward"); setCtxMenu(null); }}><FiShare2 size={15} /> Forward</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { void copyText(ctxMenu.msg!.body, "Copied"); setCtxMenu(null); }}><FiCopy size={15} /> Copy text</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setPinnedMsgFor(ctxMenu.conv, ctxMenu.msg!.id); setCtxMenu(null); showToast("Message pinned to this chat"); }}><FiPin size={15} /> Pin to chat</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("set_starred", { conv: ctxMenu.conv, msgId: ctxMenu.msg!.id, starred: !ctxMenu.msg!.starred }); }); }}>{ctxMenu.msg.starred ? "★ Unstar message" : "★ Star message"}</button>
              {ctxMenu.msg.dir === "out" && !ctxMenu.msg.deleted && (
                <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setEditMsg(ctxMenu.msg!); setReplyMsg(null); setComposer(ctxMenu.msg!.body); setCtxMenu(null); }}><FiEdit2 size={15} /> Edit</button>
              )}
              {ctxMenu.msg.file && (
                <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("download_attachment", { conv: ctxMenu.conv, msgId: ctxMenu.msg!.id }); }, "Saved to Downloads"); }}><FiDownload size={15} /> Download file</button>
              )}
              {ctxMenu.msg.dir === "out" && (
                <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full text-[#ff8a7a]" onClick={() => { const id = ctxMenu.msg!.id; setCtxMenu(null); if (deleteArmId !== id) { setDeleteArmId(id); showToast("Tap Delete again to delete for everyone"); return; } setDeleteArmId(null); void act(async () => { await call("send_delete_msg", { conv: ctxMenu.conv, targetId: id }); }, "Message deleted"); }}><FiTrash2 size={15} /> {deleteArmId === ctxMenu.msg.id ? "Tap again to delete" : "Delete"}</button>
              )}
            </>)}
            {ctxMenu.kind === "chat" && ctxEntry && (<>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { void openConv(ctxMenu.conv); setCtxMenu(null); }}><FiMessage size={15} /> Open chat</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setInfoConv(ctxMenu.conv); setShowInfoPane(true); setCtxMenu(null); }}><FiUser size={15} /> View profile</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("set_pinned", { conv: ctxMenu.conv, pinned: !ctxEntry.pinned }); }); }}>{ctxEntry.pinned ? <FiPin size={15} /> : <FiPin size={15} />} {ctxEntry.pinned ? "Unpin chat" : "Pin chat"}</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("set_archived", { conv: ctxMenu.conv, archived: !ctxEntry.archived }); }); }}><FiArchive size={15} /> {ctxEntry.archived ? "Unarchive chat" : "Archive chat"}</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("set_muted", { conv: ctxMenu.conv, muted: !ctxEntry.muted }); }); }}><FiBell size={15} /> {ctxEntry.muted ? "Unmute chat" : "Mute chat"}</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("read_conversation", { conv: ctxMenu.conv }); }); }}><FiCheck size={15} /> Mark as read</button>
                            <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { const conv = ctxMenu.conv; const msgs = snap.history?.[conv] ?? []; const text = msgs.map((x) => `[${fmtTime(x.ts)}] ${x.body || x.file?.name || ""}`.trim()).join("\n"); void copyText(text, "Transcript copied"); setCtxMenu(null); }}><FiCopy size={15} /> Copy transcript</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full text-[#ff8a7a]" onClick={() => { setCtxMenu(null); void act(async () => { await call("delete_conversation", { conv: ctxMenu.conv }); if (selected === ctxMenu.conv) { setSelected(""); setShowInfoPane(false); } }); }}><FiTrash2 size={15} /> Delete chat</button>
            </>)}
          </div>
        </>
      )}


      {dragOver && (
        <div className="fixed inset-0 z-[70] bg-black/70 fade-in flex items-center justify-center pointer-events-none">
          <div className="border-2 border-dashed border-white/40 rounded-md px-10 py-8 text-center">
            <p className="text-lg font-semibold m-0">Drop to send</p>
            <p className="text-sm text-[#8a8a8a] m-0 mt-1">Images are compressed if needed (max 512 KB)</p>
          </div>
        </div>
      )}
      {lightbox && (
        <div role="dialog" aria-modal="true" aria-label="Image viewer" className="fixed inset-0 z-[90] bg-black/90 flex flex-col items-center justify-center p-6" onClick={() => setLightbox(null)}>
          <img src={lightbox.src} alt={lightbox.name} className="lightbox-in max-h-[80vh] max-w-[92vw] object-contain rounded-md shadow-2xl" onClick={(e) => e.stopPropagation()} />
          <div className="flex items-center gap-3 mt-4" onClick={(e) => e.stopPropagation()}>
            <span className="text-sm text-[#d4d4d4] font-mono">{lightbox.name} - {fmtBytes(lightbox.size)}</span>
            <button className="btn" onClick={() => void act(async () => { await call("download_attachment", { conv: lightbox.conv, msgId: lightbox.msgId }); }, "Saved to Downloads")}><FiDownload size={15} /> Download</button>
            <button autoFocus className="icon-btn" onClick={() => setLightbox(null)} aria-label="Close image viewer"><FiX size={18} /></button>
          </div>
        </div>
      )}

      {errEl}{toastEl}
      </div>
    </div>
  );
}
