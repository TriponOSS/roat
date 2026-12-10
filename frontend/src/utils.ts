// Pure formatting/encoding helpers shared across the UI.
export function shortId(id: string): string {
  return id.length > 18 ? `${id.slice(0, 10)}...${id.slice(-6)}` : id;
}
export function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
export function fmtListTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(ts);
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "2-digit", month: "short" });
}
export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
export function dayLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
}


export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
export function isNewerVersion(latest: string, current: string): boolean {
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
export function mediaKind(url: string): "image" | "video" | null {
  try {
    const u = new URL(url.startsWith("www.") ? `https://${url}` : url);
    const p = u.pathname.toLowerCase();
    if (/\.(gif|png|jpe?g|webp|avif)$/.test(p)) return "image";
    if (/\.(mp4|webm|mov)$/.test(p)) return "video";
  } catch { /* not a URL */ }
  return null;
}

export function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(v.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function hexMix(a: string, b: string, wA: number): string {
  const [r1, g1, b1] = hexRgb(a);
  const [r2, g2, b2] = hexRgb(b);
  const m = (x: number, y: number) => Math.round(x * wA + y * (1 - wA));
  return `#${[m(r1, r2), m(g1, g2), m(b1, b2)].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}
export function inkFor(hex: string): string {
  const [r, g, b] = hexRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#111111" : "#ffffff";
}
