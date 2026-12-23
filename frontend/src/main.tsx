import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/600.css";
import "@fontsource/funnel-display/600.css";
import "./webTransport";
import App from "./App";
import "./index.css";

// Render errors must never present as a silent black window: without a
// boundary React unmounts the whole tree and all that remains is the
// body background. Show the error (and keep it in localStorage for
// offline diagnosis) with a reload escape hatch.
class AppBoundary extends React.Component<
  { children: React.ReactNode },
  { err: Error | null }
> {
  state: { err: Error | null } = { err: null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  componentDidCatch(err: Error, info: React.ErrorInfo) {
    console.error(err, info.componentStack);
    try {
      localStorage.setItem(
        "roat_render_error",
        `${String(err?.stack || err)}\n${info.componentStack ?? ""}`,
      );
    } catch { /* storage unavailable */ }
  }
  render() {
    if (this.state.err) {
      return (
        <div
          style={{
            height: "100vh",
            overflow: "auto",
            background: "#111111",
            color: "#ffb4a8",
            padding: 24,
            fontFamily: "system-ui, sans-serif",
          }}
        >
          <h2 style={{ fontSize: 18, margin: "0 0 12px" }}>roat hit a rendering error</h2>
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, lineHeight: 1.5 }}>
            {String(this.state.err.stack || this.state.err)}
          </pre>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: 16,
              padding: "8px 16px",
              borderRadius: 6,
              border: "none",
              background: "#e5e5e5",
              color: "#111111",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Dev-only harness. `?preview` renders against the fixture snapshot
// (src/devPreview.ts); `?newui` opens the experiment; `?bridge&token=…` talks
// to a real `roat web` through the dev proxy. All paths are gated on DEV, so
// they are dead code in a production build.
const devParams = new URLSearchParams(window.location.search);
if (import.meta.env.DEV && devParams.has("newui")) {
  try { localStorage.setItem("roat_exp_newui", "1"); } catch { /* storage unavailable */ }
}
const previewWanted = import.meta.env.DEV && !("__TAURI_INTERNALS__" in window) && devParams.has("preview");

void (async () => {
  if (previewWanted) {
    // Dynamic on purpose: a static import would bundle the fixture snapshot
    // into every production build. The gate above is compile-time (DEV).
    const { installPreview } = await import("./devPreview");
    installPreview();
  }
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <AppBoundary>
        <App />
      </AppBoundary>
    </React.StrictMode>,
  );
})();
