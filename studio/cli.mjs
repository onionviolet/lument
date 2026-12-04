// Render a Lumen study sheet (JSON, schema lumen-study-sheet-1 or -2) to HTML and PDF.
//   node studio/cli.mjs <sheet.json> [out-dir]
// Needs Node 22.18+ (runs the TypeScript core directly) and Google Chrome for PDF.
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { renderSheetFiles } from "./render.mjs";

const [input, outArg] = process.argv.slice(2);
if (!input) {
  console.error("usage: node studio/cli.mjs <sheet.json> [out-dir]");
  process.exit(2);
}
const sheet = JSON.parse(readFileSync(input, "utf8"));
const outDir = resolve(outArg ?? join(import.meta.dirname, "../work/study-sheets"));
const stem = basename(input).replace(/\.sheet\.json$|\.json$/, "");
const r = renderSheetFiles(sheet, outDir, stem);
if (!r.ok) {
  console.error("Invalid study sheet:\n- " + r.errors.join("\n- "));
  process.exit(1);
}
console.log(`HTML: ${r.html}`);
if (r.pdf) console.log(`PDF:  ${r.pdf}`);
if (r.note) console.log(r.note);
