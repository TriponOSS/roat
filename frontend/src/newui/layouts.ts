// Layout registry: metadata only. Settings and the shell list the available
// layouts from here, so neither has to import a layout component (which would
// drag every layout into the bundle just to render a name).
import type { LayoutId } from "./state";

export interface LayoutDef { id: LayoutId; name: string; blurb: string }

export const LAYOUTS: LayoutDef[] = [
  { id: "bar", name: "Bar", blurb: "Server rail, channel sidebar and member list, side by side." },
  { id: "slam", name: "Slam", blurb: "Workspace sidebar, channel header and grouped messages." },
  { id: "agentic", name: "Agentic", blurb: "Session rail, transcript and inspector." },
];

export const LAYOUT_KEY = "newui_layout";

export function layoutName(id: LayoutId): string {
  return LAYOUTS.find((l) => l.id === id)?.name ?? LAYOUTS[0].name;
}
