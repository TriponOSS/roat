// Experiment registry: opt-in interface work in progress, one flag per
// experiment persisted on this device. Same storage shape as the other prefs
// in App.tsx (raw localStorage, swallowed failures) so a locked-down webview
// can never break boot.

export interface Experiment {
  id: string;
  name: string;
  blurb: string;
  reloadRequired: boolean;
  status: "preview" | "stable";
}

export const EXPERIMENTS: Experiment[] = [
  {
    id: "newui",
    name: "New UI",
    blurb: "An all-new app shell for conversations, groups and server channels. Reloads into it on enable.",
    reloadRequired: true,
    status: "preview",
  },
];

export function expEnabled(id: string): boolean {
  try { return localStorage.getItem(`roat_exp_${id}`) === "1"; } catch { return false; }
}

export function setExp(id: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(`roat_exp_${id}`, "1");
    else localStorage.removeItem(`roat_exp_${id}`);
  } catch { /* storage unavailable */ }
}
