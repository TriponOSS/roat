// Settings for the New UI, at parity with the classic shell's sheet: every
// tab the classic Settings has, in a searchable two-pane surface. Appearance
// prefs persist to the same localStorage keys the classic shell reads, and
// the shell applies the ones it can render (theme, accent, font, text size,
// density, low-end); the rest keep affecting the classic layout after a
// switch, exactly as they always have.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { JSX } from "react";
import { call } from "../api";
import { Avatar, Toggle } from "../components";
import { ACCENT_PRESETS, FONT_OPTIONS } from "../appearance";
import { EXPERIMENTS, expEnabled, setExp } from "../experiments";
import {
  FiBell, FiCopy, FiCornerUpLeft, FiEye, FiGlobe, FiInfo, FiLock, FiMessage,
  FiRefreshCw, FiSearch, FiShield, FiSliders, FiSmile, FiTrash2, FiUpload, FiUser, FiX,
} from "../icons";
import { isNewerVersion, mediaKind, shortId } from "../utils";
import { Dialog, copyText } from "./parts";
import type { GifItem } from "../types";
import type { LayoutProps } from "./state";

type SettingsTab =
  | "general" | "appearance" | "chats" | "notifications" | "gifs"
  | "lock" | "network" | "security" | "advanced" | "updates" | "about" | "experiments";

const META: Record<SettingsTab, { title: string; desc: string; keys: string }> = {
  general: { title: "General", desc: "Your display name and how people find you.", keys: "name profile picture photo avatar id card" },
  appearance: { title: "Appearance", desc: "Theme, accent, font and the reading surface.", keys: "theme accent colour color font wallpaper bubble amoled dark light text size channel rail badge discord image" },
  chats: { title: "Chats", desc: "Wallpaper, density and ticks inside conversations.", keys: "wallpaper bubbles ticks density layout width messages reading compact preview" },
  notifications: { title: "Notifications", desc: "Desktop alerts for incoming messages and friend requests.", keys: "alerts sound pop desktop preview mentions bell" },
  gifs: { title: "GIFs", desc: "GIF picker provider, API key and favorites.", keys: "gif picker sticker animated giphy klippy favorites" },
  lock: { title: "App lock", desc: "PIN lock and auto-lock for this device.", keys: "pin app lock auto timeout password" },
  network: { title: "Network", desc: "Relays that carry your sealed mailboxes.", keys: "relay hub node nodes hubs mailbox directory server ping" },
  security: { title: "Security", desc: "Keys, fingerprints and device unlock.", keys: "keys fingerprints device unlock seed phrase recovery" },
  advanced: { title: "Advanced", desc: "Backup, import, setup replay and forget this account.", keys: "backup export import forget delete account data restore setup" },
  updates: { title: "Updates", desc: "App version and update checks from GitHub releases.", keys: "version update upgrade github release auto" },
  about: { title: "About", desc: "About roat and this build.", keys: "version diagnostics info build" },
  experiments: { title: "Experiments", desc: "Try in-progress interface work before it ships.", keys: "experiment preview beta new ui flags labs" },
};

const GROUPS: { label: string; items: { id: SettingsTab; label: string; icon: ReactNode }[] }[] = [
  { label: "Account", items: [
    { id: "general", label: "General", icon: <FiUser size={16} /> },
    { id: "lock", label: "App lock", icon: <FiLock size={16} /> },
    { id: "security", label: "Security", icon: <FiShield size={16} /> },
  ] },
  { label: "Interface", items: [
    { id: "appearance", label: "Appearance", icon: <FiEye size={16} /> },
    { id: "chats", label: "Chats", icon: <FiMessage size={16} /> },
    { id: "notifications", label: "Notifications", icon: <FiBell size={16} /> },
    { id: "gifs", label: "GIFs", icon: <FiSmile size={16} /> },
  ] },
  { label: "Network", items: [
    { id: "network", label: "Network", icon: <FiGlobe size={16} /> },
  ] },
  { label: "Application", items: [
    { id: "experiments", label: "Experiments", icon: <FiSliders size={16} /> },
    { id: "advanced", label: "Advanced", icon: <FiSliders size={16} /> },
    { id: "updates", label: "Updates", icon: <FiRefreshCw size={16} /> },
    { id: "about", label: "About", icon: <FiInfo size={16} /> },
  ] },
];

const read = (key: string, fallback: string) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const readOn = (key: string, fallback: boolean) => { try { const v = localStorage.getItem(key); return v === null ? fallback : v === "1"; } catch { return fallback; } };
const save = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } };

function Row({ label, hint, value, mono = false, children }: {
  label: string;
  hint?: string;
  value?: string;
  mono?: boolean;
  children?: ReactNode;
}): JSX.Element {
  return (
    <div className="grid grid-cols-1 items-center gap-2 border-b border-white/[0.06] py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
      <div className="min-w-0">
        <p className={`m-0 truncate text-[13px] ${mono ? "font-mono text-[12px] text-[#d4d4d4]" : "font-medium text-[#e8e5e0]"}`}>{label}</p>
        {hint && <p className="m-0 mt-0.5 text-[11px] leading-relaxed text-[#8a8a8a]">{hint}</p>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-start gap-2 sm:justify-end">
        {value && <span className="max-w-[260px] truncate text-[12px] tnum text-[#a3a3a3]" title={value}>{value}</span>}
        {children}
      </div>
    </div>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}): JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 flex-wrap justify-end rounded-md bg-[#1a1a1a] p-0.5">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`rounded px-2.5 py-1 text-[12px] font-semibold transition-colors ${value === v ? "bg-[#e5e5e5] text-[#111111]" : "text-[#8a8a8a] hover:text-white"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const rowButton = "btn !py-1 !text-[12px]";
const quiet = "m-0 text-[12px] leading-relaxed text-[#8a8a8a]";
const section = "m-0 mt-7 text-[13px] font-semibold text-[#e8e5e0]";

export default function Settings({ p, onClose }: { p: LayoutProps; onClose: () => void }): JSX.Element {
  const [tab, setTab] = useState<SettingsTab>("general");
  const [navQuery, setNavQuery] = useState("");

  // Appearance and chat surface.
  const [theme, setTheme] = useState<"dark" | "light" | "amoled" | "system">(() => {
    const v = read("roat_theme", "dark");
    return v === "light" || v === "amoled" || v === "system" ? v : "dark";
  });
  const [fontSize, setFontSize] = useState(() => read("roat_fontsize", "16px"));
  const [fontId, setFontId] = useState(() => read("roat_font", "manrope"));
  const [accentPresetId, setAccentPresetId] = useState(() => read("roat_accent_preset", "mono"));
  const [accentCustom, setAccentCustom] = useState(() => read("roat_accent_custom", ""));
  const [densityCompact, setDensityCompact] = useState(() => readOn("roat_density", false) || read("roat_density", "") === "compact");
  const [lowEnd, setLowEnd] = useState(() => readOn("roat_low_end", false));
  const [bubbleShape, setBubbleShape] = useState<"rounded" | "sharp" | "pill">(() => {
    const v = read("roat_bubble_shape", "rounded");
    return v === "sharp" || v === "pill" ? v : "rounded";
  });
  const [chatLayout, setChatLayout] = useState<"normal" | "oneway">(() => read("roat_chat_layout", "normal") === "oneway" ? "oneway" : "normal");
  const [chatWidth, setChatWidth] = useState<"narrow" | "default" | "wide">(() => {
    const v = read("roat_chat_width", "default");
    return v === "narrow" || v === "wide" ? v : "default";
  });
  const [channelIcon, setChannelIcon] = useState<"hash" | "avatar">(() => read("roat_channel_icon", "hash") === "avatar" ? "avatar" : "hash");
  const [discordRail, setDiscordRail] = useState(() => readOn("roat_discord_rail", true));
  const [showServers, setShowServers] = useState(() => readOn("roat_show_servers", true));
  const [showServerBadges, setShowServerBadges] = useState(() => readOn("roat_server_badges", true));
  const [bgImage, setBgImage] = useState(() => read("roat_bg_image", ""));
  const [wallpaperPattern, setWallpaperPattern] = useState<"dots" | "grid" | "gradient" | "matrix" | "none">(() => {
    const v = read("roat_wallpaper_pattern", "");
    if (v === "dots" || v === "grid" || v === "gradient" || v === "matrix" || v === "none") return v;
    return read("roat_wallpaper", "1") === "0" ? "none" : "dots";
  });
  const [chatBg, setChatBg] = useState(() => read("roat_chat_bg", ""));
  const [showStatus, setShowStatus] = useState(() => readOn("roat_show_status", true));
  const [hidePreviews, setHidePreviews] = useState(() => readOn("roat_hide_previews", false));
  const [appearanceCode, setAppearanceCode] = useState("");

  // Notifications, GIFs, updates, account actions.
  const [notifEnabled, setNotifEnabled] = useState(() => readOn("roat_notif", true));
  const [notifPreview, setNotifPreview] = useState(() => readOn("roat_notif_preview", true));
  const [notifSound, setNotifSound] = useState(() => readOn("roat_notif_sound", false));
  const [autoUpdate, setAutoUpdate] = useState(() => readOn("roat_auto_update", true));
  const [gifEnabled, setGifEnabled] = useState(() => readOn("roat_gif_enabled", true));
  const [gifProvider, setGifProvider] = useState<"giphy" | "klippy">(() => read("roat_gif_provider", "giphy") === "klippy" ? "klippy" : "giphy");
  const [gifApiKey, setGifApiKey] = useState("");
  const [gifTesting, setGifTesting] = useState(false);
  const [gifTestMsg, setGifTestMsg] = useState("");
  const [favGifs, setFavGifs] = useState<GifItem[]>(() => {
    try {
      const v = JSON.parse(read("roat_fav_gifs", "[]")) as unknown;
      return Array.isArray(v) ? (v as unknown[]).filter((x): x is GifItem => !!x && typeof x === "object" && typeof (x as GifItem).full === "string" && !!(x as GifItem).full) : [];
    } catch { return []; }
  });
  const [favGifUrl, setFavGifUrl] = useState("");
  const gifKeyReady = useRef(false);

  const [name, setName] = useState(p.snap.display_name ?? "");
  const [pinNew, setPinNew] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinCurrent, setPinCurrent] = useState("");
  const [relay, setRelay] = useState("");
  const [hub, setHub] = useState("");
  const [nodeRemoveArm, setNodeRemoveArm] = useState<string | null>(null);
  const [resetArmed, setResetArmed] = useState(false);
  const [importText, setImportText] = useState("");
  const [importName, setImportName] = useState("");
  const [importArmed, setImportArmed] = useState(false);
  const [upd, setUpd] = useState<{ tag: string; url: string } | null>(null);
  const [checked, setChecked] = useState<"none" | "done" | "failed">("none");
  const [checking, setChecking] = useState(false);
  const [updateArmed, setUpdateArmed] = useState(false);
  const [expOn, setExpOn] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {};
    for (const x of EXPERIMENTS) out[x.id] = expEnabled(x.id);
    return out;
  });
  const [reloadNeeded, setReloadNeeded] = useState(false);

  const nodes = p.snap.node_status ?? [];
  const configured = p.snap.nodes ?? [];
  const hubs = p.snap.hubs ?? [];
  const ahead = upd ? isNewerVersion(upd.tag.replace(/^v/, ""), (p.appVersion || "0.1.0").replace(/^v/, "")) : false;

  // Every local pref goes through the same storage keys the classic shell
  // reads; the shell re-reads them when it hears the appearance event.
  useEffect(() => {
    save("roat_theme", theme);
    save("roat_fontsize", fontSize);
    save("roat_font", fontId);
    save("roat_accent_preset", accentPresetId);
    save("roat_accent_custom", accentCustom);
    save("roat_density", densityCompact ? "compact" : "comfortable");
    save("roat_low_end", lowEnd ? "1" : "0");
    save("roat_bubble_shape", bubbleShape);
    save("roat_chat_layout", chatLayout);
    save("roat_chat_width", chatWidth);
    save("roat_channel_icon", channelIcon);
    save("roat_discord_rail", discordRail ? "1" : "0");
    save("roat_show_servers", showServers ? "1" : "0");
    save("roat_server_badges", showServerBadges ? "1" : "0");
    save("roat_bg_image", bgImage);
    save("roat_wallpaper_pattern", wallpaperPattern);
    save("roat_wallpaper", wallpaperPattern === "none" ? "0" : "1");
    save("roat_chat_bg", chatBg);
    save("roat_show_status", showStatus ? "1" : "0");
    save("roat_hide_previews", hidePreviews ? "1" : "0");
    save("roat_notif", notifEnabled ? "1" : "0");
    save("roat_notif_preview", notifPreview ? "1" : "0");
    save("roat_notif_sound", notifSound ? "1" : "0");
    save("roat_auto_update", autoUpdate ? "1" : "0");
    save("roat_gif_enabled", gifEnabled ? "1" : "0");
    save("roat_gif_provider", gifProvider);
    save("roat_fav_gifs", JSON.stringify(favGifs));
    try {
      document.documentElement.style.fontSize = fontSize;
      window.dispatchEvent(new Event("roat-appearance"));
    } catch { /* storage/document unavailable */ }
  }, [theme, fontSize, fontId, accentPresetId, accentCustom, densityCompact, lowEnd, bubbleShape, chatLayout, chatWidth,
    channelIcon, discordRail, showServers, showServerBadges, bgImage, wallpaperPattern, chatBg, showStatus, hidePreviews,
    notifEnabled, notifPreview, notifSound, autoUpdate, gifEnabled, gifProvider, favGifs]);

  useEffect(() => {
    void call<string | null>("get_gif_api_key")
      .then((k) => setGifApiKey(typeof k === "string" ? k : ""))
      .catch(() => undefined)
      .finally(() => { gifKeyReady.current = true; });
  }, []);
  useEffect(() => {
    if (!gifKeyReady.current) return;
    const t = window.setTimeout(() => { void call("set_gif_api_key", { key: gifApiKey }).catch(() => undefined); }, 600);
    return () => window.clearTimeout(t);
  }, [gifApiKey]);

  const q = navQuery.trim().toLowerCase();
  const matches = (id: SettingsTab) => !q || META[id].title.toLowerCase().includes(q) || META[id].desc.toLowerCase().includes(q) || META[id].keys.includes(q);
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => matches(i.id)) })).filter((g) => g.items.length > 0);
  const active = META[tab];

  const diagnostics = [
    `roat ${p.appVersion || "?"}`,
    `userid: ${p.snap.userid ?? "?"}`,
    `outbox queued: ${p.snap.outbox_len ?? 0}`,
    `contacts: ${p.snap.contacts?.length ?? 0} groups: ${p.snap.groups?.length ?? 0} servers: ${p.snap.servers?.length ?? 0}`,
    `nodes: ${configured.join(", ") || "(none)"}`,
    ...nodes.map((n) => `  ${n.addr}: ${n.state}${n.error ? ` (${n.error})` : ""}`),
    `hubs: ${hubs.join(", ") || "(none)"}`,
    `discovered: ${p.snap.discovered?.length ?? 0}`,
  ].join("\n");

  const notifyTest = async () => {
    try {
      const { isPermissionGranted, requestPermission, sendNotification } = await import("@tauri-apps/plugin-notification");
      let granted = await isPermissionGranted().catch(() => false);
      if (!granted) granted = (await requestPermission().catch(() => "denied" as const)) === "granted";
      if (granted) sendNotification({ title: "roat", body: "Notifications are working" });
      else p.notify("Notifications are not permitted on this device");
    } catch { p.notify("Desktop notifications are unavailable here"); }
  };

  const fetchGifs = async (query: string, provider: string, key: string, limit = 1): Promise<GifItem[]> => {
    const klippy = provider === "klippy";
    const endpoint = klippy
      ? query.trim() ? "https://api.klippy.com/v1/gifs/search" : "https://api.klippy.com/v1/gifs/trending"
      : query.trim() ? "https://api.giphy.com/v1/gifs/search" : "https://api.giphy.com/v1/gifs/trending";
    const url = klippy
      ? `${endpoint}?api_key=${encodeURIComponent(key)}&per_page=${limit}${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ""}`
      : `${endpoint}?api_key=${encodeURIComponent(key)}&limit=${limit}&rating=g${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ""}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${klippy ? "Klippy" : "GIPHY"} returned ${r.status}`);
    const j = (await r.json()) as { data?: { title?: string; images?: Record<string, { url?: string } | undefined> }[] };
    return (j.data ?? []).map((it) => {
      const imgs = it.images ?? {};
      const full = imgs.downsized?.url ?? imgs.fixed_height?.url ?? imgs.original?.url ?? "";
      return { full, preview: imgs.fixed_height_small?.url ?? imgs.downsized?.url ?? full, title: it.title ?? "GIF" };
    }).filter((g) => g.full);
  };

  const testGifKey = async () => {
    setGifTesting(true);
    setGifTestMsg("");
    try {
      const results = await fetchGifs("", gifProvider, gifApiKey, 1);
      setGifTestMsg(results.length ? "Connection OK. GIFs are ready." : "Connected, but no results came back.");
    } catch (e) {
      setGifTestMsg(`Failed: ${String(e)}`);
    } finally {
      setGifTesting(false);
    }
  };

  const exportAppearance = () => {
    const payload = { v: 2, theme, preset: accentPresetId, custom: accentCustom, pattern: wallpaperPattern, layout: chatLayout, bg: chatBg, shape: bubbleShape, width: chatWidth, font: fontId, compact: densityCompact, channelIcon, discordRail, showServers, showServerBadges };
    const code = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    void copyText(code).then((ok) => p.notify(ok ? "Appearance code copied" : "Could not copy to clipboard"));
  };

  const importAppearance = () => {
    try {
      let b64 = appearanceCode.trim().replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const payload = JSON.parse(decodeURIComponent(escape(atob(b64)))) as Record<string, unknown>;
      if (payload.theme === "light" || payload.theme === "dark" || payload.theme === "amoled" || payload.theme === "system") setTheme(payload.theme);
      if (typeof payload.preset === "string" && ACCENT_PRESETS.some((x) => x.id === payload.preset)) setAccentPresetId(payload.preset);
      if (typeof payload.custom === "string") setAccentCustom(payload.custom);
      if (typeof payload.pattern === "string" && ["dots", "grid", "matrix", "gradient", "none"].includes(payload.pattern)) setWallpaperPattern(payload.pattern as typeof wallpaperPattern);
      if (payload.layout === "oneway" || payload.layout === "normal") setChatLayout(payload.layout);
      if (payload.shape === "rounded" || payload.shape === "sharp" || payload.shape === "pill") setBubbleShape(payload.shape);
      if (payload.width === "narrow" || payload.width === "default" || payload.width === "wide") setChatWidth(payload.width);
      if (typeof payload.font === "string" && FONT_OPTIONS.some((f) => f.id === payload.font)) setFontId(payload.font);
      if (typeof payload.compact === "boolean") setDensityCompact(payload.compact);
      if (payload.channelIcon === "hash" || payload.channelIcon === "avatar") setChannelIcon(payload.channelIcon);
      if (typeof payload.discordRail === "boolean") setDiscordRail(payload.discordRail);
      if (typeof payload.showServers === "boolean") setShowServers(payload.showServers);
      if (typeof payload.showServerBadges === "boolean") setShowServerBadges(payload.showServerBadges);
      if (typeof payload.bg === "string") setChatBg(payload.bg);
      setAppearanceCode("");
      p.notify("Appearance imported");
    } catch {
      p.notify("That code doesn't look valid");
    }
  };

  const uploadBg = async (file: File) => {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      setBgImage(canvas.toDataURL("image/jpeg", 0.78));
      p.notify("Background image set");
    } catch { p.notify("Could not read that image"); }
  };

  const applyPreset = () => {
    setChatLayout("oneway");
    save("roat_sidebar_width", "72");
    setChannelIcon("hash");
    setDiscordRail(true);
    setShowServers(true);
    setShowServerBadges(true);
    p.notify("Discord preset applied");
  };

  const saveName = () => { void p.setDisplayName(name.trim()); };
  const removeAvatar = () => {
    void call("set_profile_pic", { picB64: "" })
      .then(() => { p.pollNow(); p.notify("Profile picture removed"); })
      .catch((e) => p.notify(String(e)));
  };
  const removeRelay = (addr: string) => { void p.setRelays(configured.filter((a) => a !== addr).join(",")); };
  const removeHub = (h: string) => { void p.setHubs(hubs.filter((x) => x !== h).join(",")); };
  const exportBackup = () => {
    void call<{ path: string }>("export_state_backup")
      .then((r) => p.notify(`Backup saved: ${r.path}`))
      .catch((e) => p.notify(String(e)));
  };
  const importBackup = () => {
    if (!importArmed) { setImportArmed(true); p.notify("Tap import again to replace this account's state"); return; }
    void call("import_state_backup", { content: importText })
      .then(() => location.reload())
      .catch((e) => p.notify(String(e)));
  };
  const forgetAccount = () => {
    if (!resetArmed) { setResetArmed(true); p.notify("Tap again to forget this account on this device"); return; }
    void call("forget_account").then(() => location.reload()).catch((e) => p.notify(String(e)));
  };
  const setPin = () => {
    void call("set_lock_pin", { pin: pinNew, currentPin: null })
      .then(() => { setPinNew(""); setPinConfirm(""); p.pollNow(); p.notify("App lock enabled"); })
      .catch((e) => p.notify(String(e)));
  };
  const changePin = () => {
    void call("set_lock_pin", { pin: pinNew, currentPin: pinCurrent })
      .then(() => { setPinNew(""); setPinConfirm(""); setPinCurrent(""); p.pollNow(); p.notify("PIN changed"); })
      .catch((e) => p.notify(String(e)));
  };
  const removePin = () => {
    void call("remove_lock_pin", { currentPin: pinCurrent })
      .then(() => { setPinCurrent(""); p.pollNow(); p.notify("App lock removed"); })
      .catch((e) => p.notify(String(e)));
  };
  const setLockTimeout = (sec: number) => {
    void call("set_lock_timeout", { sec }).then(() => p.pollNow()).catch((e) => p.notify(String(e)));
  };
  const checkUpdates = () => {
    setChecking(true);
    void p.checkUpdates()
      .then((r) => { setUpd(r); setChecked(r ? "done" : "failed"); })
      .catch(() => setChecked("failed"))
      .finally(() => setChecking(false));
  };

  const fileInput = "hidden";

  return (
    <Dialog label="Settings" open onClose={onClose} className="!h-[min(760px,92vh)] !max-w-[1040px] !overflow-hidden !p-0">
      <div className="flex h-full min-h-0 flex-col bg-[#111111] md:flex-row">
        <aside aria-label="Settings sections" className="flex max-h-[38%] w-full shrink-0 flex-col border-b border-white/[0.06] bg-[#111111] md:max-h-none md:w-[236px] md:border-b-0 md:border-r">
          <div className="shrink-0 px-3 pb-2 pt-3">
            <button type="button" onClick={() => setTab("general")} className="flex w-full items-center gap-2.5 rounded-lg p-1 text-left transition-colors hover:bg-white/[0.04]">
              <Avatar name={p.displayName} userid={p.userid} size={36} picB64={p.snap.profile_pic_b64} squircle />
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-[#e8e5e0]">{p.displayName}</span>
                <span className="block text-[11px] text-[#8a8a8a]">Edit profile</span>
              </span>
            </button>
            <div className="relative mt-3">
              <FiSearch size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8a8a8a]" />
              <input
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                aria-label="Search settings"
                placeholder="Search"
                className="nui-field field !h-8 !rounded-md !pl-8 !pr-2 !text-[12px] placeholder:text-[#8a8a8a]"
              />
            </div>
          </div>
          <nav aria-label="Settings" className="scroll-pane min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {groups.map((g) => (
              <section key={g.label}>
                <p className="m-0 px-2 pb-1 pt-3 text-[10.5px] font-semibold text-[#8a8a8a]">{g.label}</p>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {g.items.map((item) => (
                    <li key={item.id} className="m-0">
                      <button
                        type="button"
                        onClick={() => setTab(item.id)}
                        aria-current={tab === item.id ? "page" : undefined}
                        className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors ${tab === item.id ? "bg-white/[0.08] font-semibold text-white" : "text-[#a3a3a3] hover:bg-white/[0.04] hover:text-white"}`}
                      >
                        <span aria-hidden className="shrink-0 text-[#8a8a8a]">{item.icon}</span>
                        <span className="min-w-0 truncate">{item.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {groups.length === 0 && <p className="m-0 px-2 py-3 text-[12px] text-[#8a8a8a]">No settings match.</p>}
          </nav>
          <div className="shrink-0 border-t border-white/[0.06] p-2">
            <button type="button" onClick={p.exit} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-[#a3a3a3] transition-colors hover:bg-white/[0.04] hover:text-white">
              <FiCornerUpLeft size={15} /> Open the classic shell
            </button>
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.06] px-4">
            <h2 className="m-0 truncate text-[13px] font-semibold text-[#e8e5e0]">{active.title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" title="Close" className="icon-btn"><FiX size={17} /></button>
          </header>
          <div className="scroll-pane min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8 md:py-8">
            <div className="mx-auto w-full max-w-[620px]">
              <h3 className="m-0 font-display text-[22px] font-semibold text-[#e8e5e0]">{active.title}</h3>
              <p className="m-0 mt-1 text-[12px] leading-relaxed text-[#8a8a8a]">{active.desc}</p>

              {tab === "general" && (
                <>
                  <h4 className={section}>Identity</h4>
                  <div className="mt-1">
                    <Row label="Display name" hint="Contacts and group members see this name.">
                      <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Your name" placeholder="Your name" className="field !h-8 !w-[150px] !px-2 !text-[12px]" />
                      <button type="button" className={rowButton} disabled={p.busy || !name.trim() || name === (p.snap.display_name ?? "")} onClick={saveName}>Save name</button>
                    </Row>
                    <Row label="Profile picture" hint="Cropped square at 224px before it is saved.">
                      <label htmlFor="nui-avatar" className={`${rowButton} cursor-pointer`}><FiUpload size={14} /> Upload</label>
                      <input id="nui-avatar" type="file" accept="image/*" aria-label="Profile picture" className={fileInput} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void p.setAvatar(f); }} />
                      {p.snap.profile_pic_b64 && <button type="button" className={`${rowButton} !text-[#ff8a7a]`} disabled={p.busy} onClick={removeAvatar}><FiTrash2 size={14} /> Remove</button>}
                    </Row>
                    <Row label="User ID" hint="Share this with someone so they can add you." value={shortId(p.userid)}>
                      <button type="button" className={rowButton} onClick={() => p.copyId(p.userid)}>Copy</button>
                    </Row>
                    <Row label="Contact card" hint="One string carrying your ID and keys.">
                      <button type="button" className={rowButton} onClick={() => p.copyCard()}><FiCopy size={14} /> Share card</button>
                    </Row>
                  </div>
                </>
              )}

              {tab === "appearance" && (
                <>
                  <div className="mt-1">
                    <Row label="Theme" hint="Dark, light, AMOLED or follow the system.">
                      <Segmented label="Theme" value={theme} onChange={setTheme} options={[["dark", "Dark"], ["light", "Light"], ["amoled", "AMOLED"], ["system", "System"]] as const} />
                    </Row>
                    <Row label="Text size" hint="Scales text across the app.">
                      <Segmented label="Text size" value={fontSize} onChange={setFontSize} options={[["15px", "Small"], ["16px", "Default"], ["17px", "Large"]] as const} />
                    </Row>
                    <Row label="Font" hint="Interface typeface.">
                      <div className="flex flex-wrap justify-end gap-0.5 rounded-md bg-[#1a1a1a] p-0.5">
                        {FONT_OPTIONS.map((f) => (
                          <button key={f.id} type="button" aria-pressed={fontId === f.id} onClick={() => setFontId(f.id)} style={{ fontFamily: f.stack }} className={`rounded px-2 py-1 text-[12px] font-semibold ${fontId === f.id ? "bg-[#e5e5e5] text-[#111111]" : "text-[#8a8a8a] hover:text-white"}`}>{f.name}</button>
                        ))}
                      </div>
                    </Row>
                    <Row label="Chat layout" hint="Bubble chat, or Discord-style one-way rows (classic shell).">
                      <Segmented label="Chat layout" value={chatLayout} onChange={setChatLayout} options={[["normal", "Normal"], ["oneway", "One-way"]] as const} />
                    </Row>
                    <Row label="Bubble shape" hint="Corner style for chat bubbles (classic shell).">
                      <Segmented label="Bubble shape" value={bubbleShape} onChange={setBubbleShape} options={[["rounded", "Rounded"], ["sharp", "Sharp"], ["pill", "Pill"]] as const} />
                    </Row>
                    <Row label="Reading column" hint="Message width on wide windows (classic shell).">
                      <Segmented label="Reading column" value={chatWidth} onChange={setChatWidth} options={[["narrow", "Narrow"], ["default", "Default"], ["wide", "Wide"]] as const} />
                    </Row>
                    <Row label="Channel icon" hint="Servers list channels with a # or their avatar (classic shell).">
                      <Segmented label="Channel icon" value={channelIcon} onChange={setChannelIcon} options={[["hash", "# Channel"], ["avatar", "Avatar"]] as const} />
                    </Row>
                    <Row label="Discord rail" hint="Unread pill and squircle server icons in the rail (classic shell).">
                      <Toggle on={discordRail} onChange={setDiscordRail} label="Discord rail" />
                    </Row>
                    <Row label="Show servers" hint="Servers in their own pane; off merges channels into the list (classic shell).">
                      <Toggle on={showServers} onChange={setShowServers} label="Show servers" />
                    </Row>
                    <Row label="Server unread badges" hint="Counts on servers and their channels (classic shell).">
                      <Toggle on={showServerBadges} onChange={setShowServerBadges} label="Server unread badges" />
                    </Row>
                    <Row label="Discord preset" hint="One-way messages, icon rail, hashes and badges.">
                      <button type="button" className={rowButton} onClick={applyPreset}>Apply preset</button>
                    </Row>
                    <Row label="Background image" hint="Photo/PNG behind the chat area (classic shell).">
                      <label htmlFor="nui-bg" className={`${rowButton} cursor-pointer`}><FiUpload size={14} /> Upload</label>
                      <input id="nui-bg" type="file" accept="image/*" aria-label="Background image" className={fileInput} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadBg(f); }} />
                      {bgImage && <button type="button" className={`${rowButton} !text-[#ff8a7a]`} onClick={() => setBgImage("")}>Remove</button>}
                    </Row>
                    <Row label="Low-end mode" hint="Disables animations; auto-on for 2-core devices.">
                      <Toggle on={lowEnd} onChange={setLowEnd} label="Low-end mode" />
                    </Row>
                    <Row label="Accent color" hint="Primary buttons, badges and your bubbles.">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {ACCENT_PRESETS.map((a) => (
                          <button key={a.id} type="button" title={a.name} aria-label={a.name} aria-pressed={!accentCustom && accentPresetId === a.id} onClick={() => { setAccentPresetId(a.id); setAccentCustom(""); }} className={`h-7 w-7 rounded-full ${!accentCustom && accentPresetId === a.id ? "ring-2 ring-white/70 ring-offset-2 ring-offset-[#1a1a1a]" : ""}`} style={{ background: a.accent }} />
                        ))}
                        <input type="color" title="Custom accent" aria-label="Custom accent" value={accentCustom || "#38bdf8"} onChange={(e) => setAccentCustom(e.target.value)} className="h-7 w-7 cursor-pointer rounded-full border border-white/20 bg-transparent p-0.5" />
                      </div>
                    </Row>
                  </div>
                  <h4 className={section}>Appearance code</h4>
                  <p className={`${quiet} mt-1`}>Share theme, accent, wallpaper and layout as one code.</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" className={rowButton} onClick={exportAppearance}>Copy code</button>
                    <input value={appearanceCode} onChange={(e) => setAppearanceCode(e.target.value)} aria-label="Paste a code to import" placeholder="Paste a code to import" className="field min-w-0 flex-1 font-mono !text-[11px]" />
                    <button type="button" className={rowButton} disabled={!appearanceCode.trim()} onClick={importAppearance}>Import</button>
                  </div>
                </>
              )}

              {tab === "chats" && (
                <div className="mt-1">
                  <Row label="Chat wallpaper" hint="Pattern behind messages (classic shell).">
                    <Segmented label="Chat wallpaper" value={wallpaperPattern} onChange={setWallpaperPattern} options={[["dots", "Dots"], ["grid", "Grid"], ["matrix", "Matrix"], ["gradient", "Gradient"], ["none", "None"]] as const} />
                  </Row>
                  <Row label="Chat background" hint="Custom color behind messages, off = theme default (classic shell).">
                    <input type="color" title="Chat background color" aria-label="Chat background color" value={chatBg || "#1a1a1a"} onChange={(e) => setChatBg(e.target.value)} className="h-8 w-8 cursor-pointer rounded-md border border-white/15 bg-transparent p-0.5" />
                    {chatBg && <button type="button" className={rowButton} onClick={() => setChatBg("")}>Reset</button>}
                  </Row>
                  <Row label="Compact density" hint="Tighter chat list and bubbles.">
                    <Toggle on={densityCompact} onChange={setDensityCompact} label="Compact density" />
                  </Row>
                  <Row label="Delivery status" hint="Ticks and Sent/Delivered/Read labels on your messages (classic shell).">
                    <Toggle on={showStatus} onChange={setShowStatus} label="Delivery status" />
                  </Row>
                  <Row label="Hide message previews" hint="Incoming previews in the chat list show “Message hidden” (classic shell).">
                    <Toggle on={hidePreviews} onChange={setHidePreviews} label="Hide message previews" />
                  </Row>
                </div>
              )}

              {tab === "notifications" && (
                <div className="mt-1">
                  <Row label="Enable notifications" hint="Desktop alerts for incoming messages and friend requests.">
                    <Toggle on={notifEnabled} onChange={setNotifEnabled} label="Enable notifications" />
                  </Row>
                  <Row label="Show message previews" hint="Include message text (off = generic “New message”).">
                    <Toggle on={notifPreview} onChange={setNotifPreview} label="Show message previews" />
                  </Row>
                  <Row label="Notification sound" hint="Soft pop when a message arrives.">
                    <Toggle on={notifSound} onChange={setNotifSound} label="Notification sound" />
                  </Row>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button type="button" className="btn" onClick={() => void notifyTest()}>Send test notification</button>
                    <p className={quiet}>@mentions are flagged in the alert.</p>
                  </div>
                </div>
              )}

              {tab === "gifs" && (
                <>
                  <div className="mt-1">
                    <Row label="Enable GIF picker" hint="Adds a GIF button to the classic composer.">
                      <Toggle on={gifEnabled} onChange={setGifEnabled} label="Enable GIF picker" />
                    </Row>
                    <Row label="Provider" hint="Where GIF searches go.">
                      <Segmented label="GIF provider" value={gifProvider} onChange={setGifProvider} options={[["giphy", "GIPHY"], ["klippy", "Klippy"]] as const} />
                    </Row>
                    <Row label="API key" hint={`Stored on this device and sent only to ${gifProvider === "klippy" ? "Klippy" : "GIPHY"} when you search.`}>
                      <input type="password" autoComplete="off" aria-label="GIF API key" placeholder={gifProvider === "klippy" ? "Klippy API key" : "GIPHY API key"} value={gifApiKey} onChange={(e) => setGifApiKey(e.target.value)} className="field !h-8 !w-[190px] font-mono !text-[11px]" />
                      <button type="button" className={rowButton} disabled={!gifApiKey || gifTesting} onClick={() => void testGifKey()}>{gifTesting ? "Testing…" : "Test"}</button>
                      {gifTestMsg && <span className="w-full text-[11px] text-[#8a8a8a] sm:text-right">{gifTestMsg}</span>}
                    </Row>
                  </div>
                  <h4 className={section}>Favorite GIFs</h4>
                  <p className={`${quiet} mt-1`}>Saved on this device; usable in the picker without an API key.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input value={favGifUrl} onChange={(e) => setFavGifUrl(e.target.value)} aria-label="Favorite GIF URL" placeholder="https://…/fun.gif" className="field min-w-0 flex-1 font-mono !text-[11px]" />
                    <button
                      type="button"
                      className={rowButton}
                      disabled={!favGifUrl.trim()}
                      onClick={() => {
                        const u = favGifUrl.trim();
                        if (mediaKind(u) !== "image") { p.notify("Paste a direct GIF/image URL"); return; }
                        setFavGifs((prev) => [{ full: u, preview: u, title: "Favorite" }, ...prev.filter((g) => g.full !== u)].slice(0, 48));
                        setFavGifUrl("");
                        p.notify("Saved to favorites");
                      }}
                    >
                      Add
                    </button>
                  </div>
                  {favGifs.length > 0 && (
                    <div className="mt-3 grid grid-cols-4 gap-2">
                      {favGifs.map((g) => (
                        <div key={g.full} className="group/fav relative">
                          <img src={g.preview} alt={g.title} className="block aspect-video w-full rounded-md object-cover" loading="lazy" />
                          <button type="button" aria-label="Remove favorite GIF" title="Remove favorite" onClick={() => setFavGifs((prev) => prev.filter((x) => x.full !== g.full))} className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover/fav:opacity-100">✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {tab === "lock" && (
                <>
                  <p className={quiet}>Optional PIN for this device screen only. Your identity stays sealed by your recovery phrase underneath.</p>
                  {!p.snap.lock_enabled ? (
                    <div className="mt-4 flex flex-col gap-2">
                      <input className="field" type="password" aria-label="New PIN" placeholder="New PIN (4+ characters)" value={pinNew} onChange={(e) => setPinNew(e.target.value)} />
                      <input className="field" type="password" aria-label="Repeat PIN" placeholder="Repeat PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value)} />
                      <button type="button" className="btn self-start" disabled={p.busy || pinNew.length < 4 || pinNew !== pinConfirm} onClick={setPin}>Enable app lock</button>
                    </div>
                  ) : (
                    <div className="mt-4 flex flex-col gap-2">
                      <input className="field" type="password" aria-label="Current PIN" placeholder="Current PIN" value={pinCurrent} onChange={(e) => setPinCurrent(e.target.value)} />
                      <input className="field" type="password" aria-label="New PIN" placeholder="New PIN (leave blank to keep)" value={pinNew} onChange={(e) => setPinNew(e.target.value)} />
                      <input className="field" type="password" aria-label="Repeat new PIN" placeholder="Repeat new PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value)} />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn" disabled={p.busy || pinNew.length < 4 || pinNew !== pinConfirm} onClick={changePin}>Change PIN</button>
                        <button type="button" className="btn !text-[#ff8a7a]" disabled={p.busy || !pinCurrent} onClick={removePin}>Remove lock</button>
                      </div>
                      <label className="mt-2 text-[12px] font-semibold text-[#d4d4d4]">Auto-lock after inactivity</label>
                      <select aria-label="Auto-lock after inactivity" className="field" value={String(p.snap.lock_timeout_sec ?? 0)} onChange={(e) => setLockTimeout(Number(e.target.value))}>
                        <option value="0">Never</option>
                        <option value="60">1 minute</option>
                        <option value="300">5 minutes</option>
                        <option value="900">15 minutes</option>
                        <option value="3600">1 hour</option>
                      </select>
                    </div>
                  )}
                </>
              )}

              {tab === "network" && (
                <>
                  <h4 className={section}>Relay nodes</h4>
                  <p className={`${quiet} mt-1`}>Nodes store your sealed mailboxes. Clients deposit to up to 3 replicas picked by recipient hash.</p>
                  <div className="mt-1">
                    {nodes.length > 0 ? nodes.map((n) => (
                      <Row key={n.addr} label={n.addr} hint={n.error ?? undefined} mono>
                        <span className={`text-[11px] font-semibold ${n.state === "ok" ? "text-[#3dd68c]" : n.state === "err" ? "text-[#ff8a7a]" : "text-[#8a8a8a]"}`}>{n.state}</span>
                        <button type="button" className="icon-btn !h-6 !w-6" aria-label="Copy node address" title="Copy node address" onClick={() => void copyText(n.addr).then(() => p.notify("Node address copied"))}><FiCopy size={12} /></button>
                        {nodeRemoveArm === n.addr ? (
                          <button type="button" className="btn !bg-[#5c2323] !px-2 !py-0.5 !text-[11px] !text-[#ffb4a8]" onClick={() => { setNodeRemoveArm(null); removeRelay(n.addr); }}>Remove?</button>
                        ) : (
                          <button type="button" className="icon-btn !h-6 !w-6" aria-label="Remove node" title="Remove node" onClick={() => setNodeRemoveArm(n.addr)}><FiX size={13} /></button>
                        )}
                      </Row>
                    )) : configured.map((addr) => (
                      <Row key={addr} label={addr} mono><span className="text-[11px] text-[#8a8a8a]">no status yet</span></Row>
                    ))}
                    {nodes.length === 0 && configured.length === 0 && <p className="m-0 py-3 text-[12px] text-[#8a8a8a]">No relay configured. Add a node or a hub below.</p>}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input value={relay} onChange={(e) => setRelay(e.target.value)} aria-label="Relay address" placeholder="host:port or https://…" className="field min-w-0 flex-1 font-mono !text-[12px]" />
                    <button type="button" className="btn shrink-0" disabled={p.busy || !relay.trim()} onClick={() => { void p.setRelays([...configured, relay.trim()].join(",")); setRelay(""); }}>Add node</button>
                    <button type="button" className="btn shrink-0" disabled={p.busy} onClick={() => p.pollNow()}><FiRefreshCw size={15} /> Poll now</button>
                    <button type="button" className="btn shrink-0" disabled={p.busy} onClick={() => { void call("refresh_directory").then(() => p.notify("Directory refreshed")).catch((e) => p.notify(String(e))); }}>Refresh directory</button>
                  </div>

                  <h4 className={section}>Hubs</h4>
                  <p className={`${quiet} mt-1`}>Hubs list live relay nodes by signed heartbeat directory. They never see your messages.</p>
                  <div className="mt-1">
                    {hubs.map((h) => (
                      <Row key={h} label={h.split("@")[0]} hint={h.split("@")[1] ? `fp ${h.split("@")[1].slice(0, 12)}…` : undefined} mono>
                        <button type="button" className="icon-btn !h-6 !w-6" aria-label="Copy hub address and fingerprint" title="Copy hub" onClick={() => void copyText(h).then(() => p.notify("Hub copied"))}><FiCopy size={12} /></button>
                        {nodeRemoveArm === `hub:${h}` ? (
                          <button type="button" className="btn !bg-[#5c2323] !px-2 !py-0.5 !text-[11px] !text-[#ffb4a8]" onClick={() => { setNodeRemoveArm(null); removeHub(h); }}>Remove?</button>
                        ) : (
                          <button type="button" className="icon-btn !h-6 !w-6" aria-label="Remove hub" title="Remove hub" onClick={() => setNodeRemoveArm(`hub:${h}`)}><FiX size={13} /></button>
                        )}
                      </Row>
                    ))}
                    {hubs.length === 0 && <p className="m-0 py-3 text-[12px] text-[#8a8a8a]">No hub configured.</p>}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input value={hub} onChange={(e) => setHub(e.target.value)} aria-label="Hub address and fingerprint" placeholder="hub.example:4002@fingerprint" className="field min-w-0 flex-1 font-mono !text-[12px]" />
                    <button type="button" className="btn shrink-0" disabled={p.busy || !hub.trim()} onClick={() => { void p.setHubs([...hubs, hub.trim()].join(",")); setHub(""); }}>Add hub</button>
                  </div>

                  {(p.snap.discovered?.length ?? 0) > 0 && (
                    <>
                      <h4 className={section}>Discovered via hubs</h4>
                      <p className={`${quiet} mt-1`}>Live nodes from hub directories. Add one to pin it as your relay.</p>
                      <div className="mt-2 flex flex-col gap-2">
                        {p.snap.discovered!.map((d) => {
                          const added = configured.includes(d.addr);
                          return (
                            <div key={d.addr + d.type} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/[0.03] p-2 ring-1 ring-white/[0.06]">
                              <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10.5px] font-semibold">{d.type.toUpperCase()}</span>
                              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-[#d4d4d4]">{d.addr}</span>
                              <span className="shrink-0 text-[11px] text-[#8a8a8a]">{d.capacity} slots{d.region ? ` · ${d.region}` : ""}</span>
                              {added ? <span className="text-[11px] text-[#8a8a8a]">Added</span> : (
                                <button type="button" className={rowButton} onClick={() => { void p.setRelays([...configured, d.addr].join(",")); }}>Add</button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </>
              )}

              {tab === "security" && (
                <>
                  <h4 className={section}>Keys</h4>
                  <div className="mt-1">
                    <Row label="Recipient key" mono value={shortId(p.snap.recipient_key_id ?? "")} />
                    <Row label="Signer key" mono value={shortId(p.snap.sender_key_id ?? "")} />
                    <Row label="Auth" value={p.snap.auth_mode ?? "unknown"} />
                  </div>
                  <p className={`${quiet} mt-3`}>There is no forward secrecy in the xsro envelope yet, so recorded messages decrypt if a recipient key leaks. This device stays unlocked with an encrypted device key stored only here.</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" className="btn" disabled={p.busy} onClick={() => { p.lock(p.snap.lock_enabled ? "ui" : "cmd"); onClose(); }}><FiLock size={15} /> Lock roat now</button>
                    <button type="button" className="btn" onClick={() => { void call("delete_device_key").then(() => p.notify("Next launch will require your recovery phrase")).catch((e) => p.notify(String(e))); }}>Require recovery phrase on next launch</button>
                  </div>
                </>
              )}

              {tab === "advanced" && (
                <>
                  <h4 className={section}>First-time setup</h4>
                  <p className={`${quiet} mt-1`}>Replay the welcome flow: theme, accent, wallpaper, font, network nodes and your identity card. It lives in the classic shell.</p>
                  <div className="mt-2"><button type="button" className="btn" onClick={p.exit}><FiCornerUpLeft size={15} /> Open the classic shell for setup</button></div>

                  <h4 className={section}>Backup</h4>
                  <p className={`${quiet} mt-1`}>Export your encrypted state file to Downloads. It cannot unlock without your recovery phrase.</p>
                  <div className="mt-2"><button type="button" className="btn" disabled={p.busy} onClick={exportBackup}>Export backup</button></div>
                  <p className={`${quiet} mt-3`}>Importing replaces this device's current account state. Unlock afterwards with that backup's recovery phrase.</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label htmlFor="nui-import" className={`${rowButton} cursor-pointer`}>Choose backup file</label>
                    <input
                      id="nui-import"
                      type="file"
                      accept=".sealed,.json"
                      className={fileInput}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        setImportName(f.name);
                        setImportArmed(false);
                        const r = new FileReader();
                        r.onload = () => setImportText(String(r.result ?? ""));
                        r.readAsText(f);
                      }}
                    />
                    {importName && <span className="min-w-0 truncate font-mono text-[11px] text-[#8a8a8a]">{importName}</span>}
                    <button type="button" className={`${rowButton} !text-[#ff8a7a]`} disabled={p.busy || !importText} onClick={importBackup}>{importArmed ? "Tap again to import" : "Import backup"}</button>
                  </div>

                  <h4 className={`${section} !text-[#ff8a7a]`}>Forget account</h4>
                  <p className={`${quiet} mt-1`}>Removes your identity, chats and device key from this device only. The same recovery phrase restores the identity anywhere else.</p>
                  <div className="mt-2"><button type="button" className={`${rowButton} !text-[#ff8a7a]`} onClick={forgetAccount}>{resetArmed ? "Tap again to forget this account" : "Forget account"}</button></div>
                </>
              )}

              {tab === "updates" && (
                <>
                  <div className="mt-1">
                    <Row label="Automatic update checks" hint="Check GitHub releases on launch and install new versions (classic shell performs the auto-install).">
                      <Toggle on={autoUpdate} onChange={setAutoUpdate} label="Automatic update checks" />
                    </Row>
                    <Row label="Version" value={p.appVersion || "unknown"} mono />
                    {checked === "done" && <Row label="Latest" value={ahead ? upd?.tag ?? "unknown" : "you are up to date"} mono />}
                    {checked === "failed" && <Row label="Latest" value="check failed" />}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button type="button" className="btn" disabled={checking} onClick={checkUpdates}><FiRefreshCw size={15} /> {checking ? "Checking…" : "Check now"}</button>
                    {checked === "done" && ahead && upd && <button type="button" className="btn" onClick={() => p.openExternal(upd.url)}>Release notes</button>}
                    {checked === "done" && ahead && (updateArmed
                      ? <button type="button" className="btn !bg-[#5c2323] !text-[#ffb4a8]" disabled={p.busy} onClick={() => { setUpdateArmed(false); void p.updateNow(); }}>Confirm install</button>
                      : <button type="button" className="btn" onClick={() => setUpdateArmed(true)}>Install update</button>)}
                  </div>
                </>
              )}

              {tab === "about" && (
                <>
                  <div className="mt-2 flex flex-col items-center gap-2 py-2 text-center">
                    <img src="/logo.png" alt="roat logo" className="h-16 w-16 select-none rounded-md" />
                    <p className="m-0 font-display text-[22px] font-semibold">roat</p>
                    <p className={`${quiet} max-w-[340px]`}>Seed-only decentralized messenger with xsro-sealed messages and relay mailboxes. Version {p.appVersion || "0.1.0"}</p>
                  </div>
                  <div className="mt-2">
                    <Row label="Account" value={p.displayName} />
                    <Row label="User ID" value={shortId(p.userid)} mono />
                    <Row label="Auth" value={p.snap.auth_mode ?? "unknown"} />
                    <Row label="Contacts" value={String(p.snap.contacts?.length ?? 0)} mono />
                    <Row label="Groups" value={String(p.snap.groups?.length ?? 0)} mono />
                    <Row label="Servers" value={String(p.snap.servers?.length ?? 0)} mono />
                    <Row label="Discovered" value={String(p.snap.discovered?.length ?? 0)} mono />
                    <Row label="Outbox" value={`${p.snap.outbox_len ?? 0} queued`} mono />
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button type="button" className="btn" onClick={() => void copyText(diagnostics).then((ok) => p.notify(ok ? "Diagnostics copied" : "Could not copy to clipboard"))}><FiInfo size={15} /> Copy diagnostics</button>
                    <span className="text-[11px] text-[#8a8a8a]">Version, relay/hub status and counts only.</span>
                  </div>
                </>
              )}

              {tab === "experiments" && (
                <>
                  <p className={quiet}>Opt-in builds of interface work in progress. Each one stores a flag on this device only.</p>
                  <div className="mt-3 flex flex-col">
                    {EXPERIMENTS.map((x) => (
                      <Row key={x.id} label={x.name} hint={`${x.blurb}${x.reloadRequired ? " Needs a reload to take effect." : ""}`}>
                        <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#8a8a8a]">{x.status}</span>
                        <Toggle
                          on={expOn[x.id] ?? false}
                          onChange={(v) => {
                            setExp(x.id, v);
                            setExpOn((prev) => ({ ...prev, [x.id]: v }));
                            if (x.reloadRequired) setReloadNeeded(true);
                          }}
                          label={x.name}
                        />
                      </Row>
                    ))}
                  </div>
                  {reloadNeeded && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
                      <div>
                        <p className="m-0 text-[13px] font-semibold text-[#e8e5e0]">Reload required</p>
                        <p className={`${quiet} mt-0.5`}>Apply the experiment change now.</p>
                      </div>
                      <button type="button" className="btn-primary" onClick={() => location.reload()}>Reload now</button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
