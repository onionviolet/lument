import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";

/** The parts of pdf.js that some files need beside its code: code tables for Chinese and Japanese fonts, stand-ins for
 *  fonts a file only names, and the picture formats scanners use. Each is fetched only when a PDF asks for it. */
function pdfParts(): Plugin {
  const home = "node_modules/pdfjs-dist", wanted = (folder: string, name: string) => folder !== "wasm" || !name.startsWith("quickjs");
  // Looked up when they are needed: a config read elsewhere, as one test does, has no pdf.js beside it.
  const files = () => ["cmaps", "standard_fonts", "wasm"].flatMap((folder) => readdirSync(join(home, folder)).filter((n) => wanted(folder, n)).map((n) => `${folder}/${n}`));
  const type = (name: string) => (name.endsWith(".js") ? "text/javascript" : name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
  return {
    name: "lumen-pdf-parts",
    configureServer(server) {
      server.middlewares.use("/pdfjs", (req, res, next) => {
        const name = (req.url ?? "").split("?")[0].slice(1);
        if (!files().includes(name) || !existsSync(join(home, name))) return next();
        res.setHeader("content-type", type(name));
        res.end(readFileSync(join(home, name)));
      });
    },
    generateBundle() { if (this.environment?.name !== "ssr") for (const name of files()) this.emitFile({ type: "asset", fileName: `pdfjs/${name}`, source: readFileSync(join(home, name)) }); },
  };
}
export default defineConfig({
  plugins: [react(), pdfParts()],
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1100 },
  // Scratch builds can include a disk image shortcut to /Applications.
  test: { exclude: [...configDefaults.exclude, ".claude/**", ".local/**", "work/**", ".worktrees/**"] },
});
