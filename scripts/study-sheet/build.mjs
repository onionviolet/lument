// Render a Lumen study sheet (JSON, schema lumen-study-sheet-1) to HTML and PDF.
//   node scripts/study-sheet/build.mjs <sheet.json> [out-dir]
// Prints with headless Chrome into a throwaway profile. No network, no app data.
// Needs Node 22.18+ (runs src/study-sheet.ts directly) and Google Chrome.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [input, outArg] = process.argv.slice(2);
if (!input) {
  console.error("usage: node scripts/study-sheet/build.mjs <sheet.json> [out-dir]");
  process.exit(2);
}
const root = resolve(import.meta.dirname, "../..");
const { renderStudySheetHtml, validateStudySheet } = await import(pathToFileURL(join(root, "src/study-sheet.ts")).href);
const sheet = JSON.parse(readFileSync(input, "utf8"));
const errs = validateStudySheet(sheet);
if (errs.length) {
  console.error("Invalid study sheet:\n- " + errs.join("\n- "));
  process.exit(1);
}
const outDir = resolve(outArg ?? join(root, "work/study-sheets"));
mkdirSync(outDir, { recursive: true });
const stem = basename(input).replace(/\.sheet\.json$|\.json$/, "");
const htmlPath = join(outDir, `${stem}.html`);
const pdfPath = join(outDir, `${stem}.pdf`);
writeFileSync(htmlPath, renderStudySheetHtml(sheet));

const chrome = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
if (!chrome) {
  console.log(`HTML written: ${htmlPath}\nNo Chrome found (set CHROME_PATH); open the HTML and print to PDF.`);
  process.exit(0);
}
const profile = mkdtempSync(join(tmpdir(), "lumen-sheet-"));
try {
  const r = spawnSync(
    chrome,
    ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${profile}`, `--print-to-pdf=${pdfPath}`, pathToFileURL(htmlPath).href],
    { encoding: "utf8", timeout: 120000 },
  );
  if (!existsSync(pdfPath)) {
    console.error("Chrome did not produce a PDF:\n" + (r.stderr ?? ""));
    process.exit(1);
  }
} finally {
  rmSync(profile, { recursive: true, force: true });
}
console.log(`HTML: ${htmlPath}\nPDF:  ${pdfPath}`);
