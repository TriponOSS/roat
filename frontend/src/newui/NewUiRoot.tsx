// New UI experiment shell. It owns the three gates (loading, locked, failed)
// and then renders whichever layout the stored preference names. Layouts are
// pure views over LayoutProps, so nothing else here knows about commands or
// data. No window or titlebar APIs: this also renders under `roat web`.
import { useEffect, useState } from "react";
import type { JSX } from "react";
import { ACCENT_PRESETS, FONT_OPTIONS } from "../appearance";
import { hexMix, inkFor } from "../utils";
import ChatsLayout from "./ChatsLayout";
import { exitNewUi, useNewUi } from "./state";

interface ShellPrefs {
  theme: "dark" | "light" | "amoled" | "system";
  compact: boolean;
  lowEnd: boolean;
  accentPreset: string;
  accentCustom: string;
  fontId: string;
  fontSize: string;
}

/** The same device preferences the classic shell reads. Settings writes them
 *  and fires `roat-appearance`; the shell re-reads, so theme, accent, font,
 *  text size, density and low-end apply without a reload. */
function readShellPrefs(): ShellPrefs {
  let base: ShellPrefs = { theme: "dark", compact: false, lowEnd: false, accentPreset: "mono", accentCustom: "", fontId: "manrope", fontSize: "16px" };
  try {
    const theme = localStorage.getItem("roat_theme");
    const low = localStorage.getItem("roat_low_end");
    const cores = navigator.hardwareConcurrency || 4;
    const mem = "deviceMemory" in navigator ? navigator.deviceMemory : undefined;
    base = {
      theme: theme === "light" || theme === "amoled" || theme === "system" ? theme : "dark",
      compact: localStorage.getItem("roat_density") === "compact",
      lowEnd: low !== null ? low === "1" : cores <= 2 || (typeof mem === "number" && mem <= 2),
      accentPreset: localStorage.getItem("roat_accent_preset") || "mono",
      accentCustom: localStorage.getItem("roat_accent_custom") || "",
      fontId: localStorage.getItem("roat_font") || "manrope",
      fontSize: localStorage.getItem("roat_fontsize") || "16px",
    };
  } catch { /* storage unavailable: defaults are the classic ones */ }
  return base;
}

function useShellClass(): string {
  const [prefs, setPrefs] = useState<ShellPrefs>(readShellPrefs);
  const [systemDark, setSystemDark] = useState(() => { try { return window.matchMedia("(prefers-color-scheme: dark)").matches; } catch { return true; } });
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const fn = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  useEffect(() => {
    const fn = () => setPrefs(readShellPrefs());
    window.addEventListener("roat-appearance", fn);
    return () => window.removeEventListener("roat-appearance", fn);
  }, []);
  useEffect(() => {
    const preset = ACCENT_PRESETS.find((p) => p.id === prefs.accentPreset) ?? ACCENT_PRESETS[0];
    const custom = prefs.accentCustom;
    const root = document.documentElement;
    root.style.setProperty("--accent", custom || preset.accent);
    root.style.setProperty("--accent-ink", custom ? inkFor(custom) : preset.ink);
    root.style.setProperty("--own-bubble", custom ? hexMix(custom, "#000000", 0.4) : preset.own);
    root.style.setProperty("--own-bubble-light", custom ? hexMix(custom, "#ffffff", 0.84) : preset.ownLight);
    root.style.fontSize = prefs.fontSize;
    const font = FONT_OPTIONS.find((f) => f.id === prefs.fontId) ?? FONT_OPTIONS[0];
    root.style.setProperty("--font-sans", font.stack);
  }, [prefs]);
  const resolved = prefs.theme === "system" ? (systemDark ? "dark" : "light") : prefs.theme;
  return `${prefs.compact ? "compact-ui " : ""}${resolved === "light" ? "theme-light" : resolved === "amoled" ? "theme-amoled" : ""} theme-trans${prefs.lowEnd ? " low-end" : ""}`;
}

export default function NewUiRoot(): JSX.Element {
  const { state, loading, locked, error } = useNewUi();
  const shell = useShellClass();

  if (!state) {
    if (locked) {
      return (
        <div className={`flex h-screen w-screen flex-col items-center justify-center gap-3 bg-[#111111] px-6 text-center text-white ${shell}`}>
          <p className="m-0 text-sm text-[#a3a3a3]">This account is locked. Unlock it in the classic shell, then reopen the New UI.</p>
          <button className="btn" onClick={exitNewUi}>Back to classic UI</button>
        </div>
      );
    }
    if (loading) {
      return (
        <div className={`flex h-screen w-screen items-center justify-center bg-[#111111] text-white ${shell}`}>
          <p aria-busy="true" className="m-0 text-sm text-[#8a8a8a]">Starting up…</p>
        </div>
      );
    }
    return (
      <div className={`flex h-screen w-screen flex-col items-center justify-center gap-3 bg-[#111111] px-6 text-center text-white ${shell}`}>
        <p role="alert" className="m-0 max-w-[52ch] text-sm text-[#ffb4a8]">{error || "The New UI could not read this account."}</p>
        <button className="btn" onClick={exitNewUi}>Back to classic UI</button>
      </div>
    );
  }

  // A boxless wrapper carries the shell classes, so the layout keeps its own
  // h-screen root and still inherits theme, density and low-end overrides.
  return <div className={`contents ${shell}`}><ChatsLayout {...state} /></div>;
}
