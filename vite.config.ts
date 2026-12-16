import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Writes dist/sw.js from sw/sw.js with this build's file list and version. */
function serviceWorker(): Plugin {
  return {
    name: "wine-cellar-service-worker",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith(".map") && f !== "index.html")
        .sort();
      const version = createHash("sha256").update(files.join("\n")).digest("hex").slice(0, 12);
      const source = readFileSync(new URL("./sw/sw.js", import.meta.url), "utf8")
        .replace("__VERSION__", version)
        .replace("__PRECACHE__", JSON.stringify(files));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

/** "2026-12-16 · ec23d05": shown in Settings › Account, to tell which version a device is running. */
function buildName(): string {
  let commit = "";
  try {
    commit = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    // Not a git checkout.
  }
  return [new Date().toISOString().slice(0, 10), commit].filter(Boolean).join(" · ");
}

// Served from https://justinbuzzer.github.io/wine-cellar/ (and /wine-cellar/ locally).
export default defineConfig({
  base: "/wine-cellar/",
  plugins: [react(), serviceWorker()],
  // three.js (the 3D line-up on tasting pages) is one ~570 kB file, loaded only there.
  build: { chunkSizeWarningLimit: 600 },
  define: { __BUILD__: JSON.stringify(buildName()) },
  server: { port: 5173, strictPort: true },
});
