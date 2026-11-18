// Write a study sheet to HTML, and to PDF when Chrome is present.
// No network, no app data. Chrome runs in a throwaway profile.
import { writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { renderStudySheetHtml, validateStudySheet } from "./core/study-sheet.ts";

export { validateStudySheet };

export function renderSheetFiles(sheet, outDir, stem) {
  const errs = validateStudySheet(sheet);
  if (errs.length) return { ok: false, errors: errs };
  mkdirSync(outDir, { recursive: true });
  const htmlPath = join(outDir, `${stem}.html`);
  const pdfPath = join(outDir, `${stem}.pdf`);
  writeFileSync(htmlPath, renderStudySheetHtml(sheet));
  const chrome = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
  if (!chrome) return { ok: true, html: htmlPath, note: "No Chrome found (set CHROME_PATH); open the HTML and print to PDF." };
  const profile = mkdtempSync(join(tmpdir(), "lumen-sheet-"));
  try {
    const r = spawnSync(chrome, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${profile}`, `--print-to-pdf=${pdfPath}`, pathToFileURL(htmlPath).href], { encoding: "utf8", timeout: 120000 });
    if (!existsSync(pdfPath)) return { ok: true, html: htmlPath, note: "Chrome did not produce a PDF: " + (r.stderr ?? "").slice(0, 300) };
    return { ok: true, html: htmlPath, pdf: pdfPath };
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
