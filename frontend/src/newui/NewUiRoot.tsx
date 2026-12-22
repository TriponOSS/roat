// New UI experiment shell. It owns the three gates (loading, locked, failed)
// and then renders whichever layout the stored preference names. Layouts are
// pure views over LayoutProps, so nothing else here knows about commands or
// data. No window or titlebar APIs: this also renders under `roat web`.
import { useEffect, useState } from "react";
import type { JSX } from "react";
import AgenticLayout from "./AgenticLayout";
import BarLayout from "./BarLayout";
import SlamLayout from "./SlamLayout";
import { exitNewUi, useNewUi } from "./state";

// Theme, density and low-end are the same device settings the classic shell
// reads, so the New UI has to wear the same root classes or Settings >
// Appearance and density do nothing here. Read once per mount, like the
// experiment flags themselves: changing them means the classic shell, which
// reloads into the New UI anyway.
function useShellClass(): string {
  const [theme] = useState(() => {
    try {
      const v = localStorage.getItem("roat_theme");
      return v === "light" || v === "amoled" || v === "system" ? v : "dark";
    } catch { return "dark"; }
  });
  const [compact] = useState(() => { try { return localStorage.getItem("roat_density") === "compact"; } catch { return false; } });
  const [lowEnd] = useState(() => {
    try {
      const v = localStorage.getItem("roat_low_end");
      if (v !== null) return v === "1";
      const cores = navigator.hardwareConcurrency || 4;
      // deviceMemory is not in lib.dom; read it only if the engine has it.
      const mem = "deviceMemory" in navigator ? navigator.deviceMemory : undefined;
      return cores <= 2 || (typeof mem === "number" && mem <= 2);
    } catch { return false; }
  });
  const [systemDark, setSystemDark] = useState(() => { try { return window.matchMedia("(prefers-color-scheme: dark)").matches; } catch { return true; } });
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const fn = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  const resolved = theme === "system" ? (systemDark ? "dark" : "light") : theme;
  return `${compact ? "compact-ui " : ""}${resolved === "light" ? "theme-light" : resolved === "amoled" ? "theme-amoled" : ""} theme-trans${lowEnd ? " low-end" : ""}`;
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

  // A boxless wrapper carries the shell classes, so a layout keeps its own
  // h-screen root and still inherits theme, density and low-end overrides.
  switch (state.layout) {
    case "bar":
      return <div className={`contents ${shell}`}><BarLayout {...state} /></div>;
    case "slam":
      return <div className={`contents ${shell}`}><SlamLayout {...state} /></div>;
    case "agentic":
      return <div className={`contents ${shell}`}><AgenticLayout {...state} /></div>;
    default:
      // A LayoutId added to the union without a view still renders something
      // rather than an empty window: the first registered layout.
      return <div className={`contents ${shell}`}><BarLayout {...state} /></div>;
  }
}
