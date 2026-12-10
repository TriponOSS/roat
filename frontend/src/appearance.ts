// Appearance presets (fonts + accent colors) for Settings/setup.
export interface AccentPreset { id: string; name: string; accent: string; ink: string; own: string; ownLight: string }
export const FONT_OPTIONS: { id: string; name: string; stack: string }[] = [
  { id: "manrope", name: "Manrope", stack: '"Manrope", ui-sans-system, system-ui, sans-serif' },
  { id: "system", name: "System", stack: 'ui-sans-system, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: "serif", name: "Serif", stack: 'Georgia, "Times New Roman", serif' },
  { id: "mono", name: "Mono", stack: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
  { id: "rounded", name: "Rounded", stack: 'ui-rounded, "SF Pro Rounded", "Segoe UI Rounded", system-ui, sans-serif' },
];
export const ACCENT_PRESETS: AccentPreset[] = [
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
