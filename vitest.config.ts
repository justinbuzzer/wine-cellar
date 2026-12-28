// Automatic tests (npm test). They run before every publish: if one fails, nothing goes live.
// They use a made-up cellar in a pretend OneDrive, never a real workbook or the network.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Dates behave the same on every computer that runs these.
process.env.TZ = "Asia/Singapore";

export default defineConfig({
  base: "/wine-cellar/",
  plugins: [react()],
  define: { __BUILD__: JSON.stringify("test") },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
  },
});
