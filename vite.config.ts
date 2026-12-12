import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1100 },
  // Agent worktrees and scratch output hold other checkouts' tests.
  test: { exclude: [...configDefaults.exclude, ".claude/**", "work/**", ".worktrees/**"] },
});
