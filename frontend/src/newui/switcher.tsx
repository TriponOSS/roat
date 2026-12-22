// Layout switcher: the way layouts are changed from inside the New UI, and
// the single place the experiment is left (it owns the one "Back to classic
// UI" affordance every layout renders, compact or not). Each layout receives
// layout/setLayout/exit, so the control lives in the chrome that layout
// already owns.
import type { JSX } from "react";
import { FiCornerUpLeft } from "../icons";
import { LAYOUTS, layoutName } from "./layouts";
import type { LayoutId } from "./state";

export function LayoutSwitcher(props: { layout: LayoutId; setLayout: (id: LayoutId) => void; exit: () => void; compact?: boolean }): JSX.Element {
  const { layout, setLayout, exit, compact = false } = props;
  return (
    <div className={`flex items-center gap-1.5 ${compact ? "w-full" : ""}`}>
      {/* aria-pressed on the segments rather than a radiogroup: they apply
          immediately, they are not a form choice waiting on a submit. */}
      <div role="group" aria-label={`Layout: ${layoutName(layout)}`} className="grid min-w-0 flex-1 grid-cols-3 gap-0.5 rounded-md bg-white/[0.06] p-0.5">
        {LAYOUTS.map((l) => (
          <button
            key={l.id}
            type="button"
            title={l.blurb}
            aria-pressed={layout === l.id}
            onClick={() => setLayout(l.id)}
            className={`min-w-0 truncate rounded font-semibold transition-colors ${compact ? "px-1.5 py-1 text-[11px]" : "px-3 py-1.5 text-[13px]"} ${layout === l.id ? "bg-white/15 text-white" : "text-[#a3a3a3] hover:bg-white/[0.06] hover:text-white"}`}
          >
            {compact && l.id === "agentic" ? "Agent" : l.name}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={exit}
        title="Back to classic UI"
        aria-label="Back to classic UI"
        className={compact ? "icon-btn" : "btn-ghost"}
      >
        <FiCornerUpLeft size={compact ? 18 : 16} />
        {!compact && <span>Classic UI</span>}
      </button>
    </div>
  );
}
