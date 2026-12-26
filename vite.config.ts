import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1100 },
  // Scratch builds can include a disk image shortcut to /Applications.
  test: { exclude: [...configDefaults.exclude, ".claude/**", ".local/**", "work/**", ".worktrees/**"] },
});
