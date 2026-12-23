import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // `?bridge` + a `roat web` server on 8096: the page is served edited-HMR
    // from here while every command and the event stream go to the real core.
    proxy: {
      "/rpc": "http://127.0.0.1:8096",
      "/events": "http://127.0.0.1:8096",
    },
  },
});
