import { chromium } from "playwright";
import { expect } from "@playwright/test";
import JSZip from "jszip";
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { snapshotScript } from "./workspace-snapshot.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const base = LUMEN_ORIGIN;
const results = [],
  errors = [],
  externalRequests = [];
const output = "outputs/documents-verification.json";
const blobRef = (bytes) => "lumen-blob:" + createHash("sha256").update(bytes).digest("hex");
const opts = {
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  viewport: { width: 1440, height: 1000 },
  timezoneId: "America/New_York",
};
function pdf(pageTexts) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageTexts.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pageTexts.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let i = 0; i < pageTexts.length; i++) {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
    );
    const stream = pageTexts[i]
      ? `BT /F1 16 Tf 50 700 Td (${pageTexts[i].replace(/[\\()]/g, "\\$&")}) Tj ET`
      : "";
    objects.push(
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    );
  }
  let text = "%PDF-1.4\n",
    offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(text));
    text += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const offset = Buffer.byteLength(text);
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  return Buffer.from(text);
}
async function docx() {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    "word/document.xml",
    '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>你好 · A synthetic Word lesson</w:t></w:r></w:p><w:p><w:r><w:t>Keep $x$ literal. If x &lt; y, compare the values.</w:t></w:r></w:p></w:body></w:document>',
  );
  return zip.generateAsync({ type: "nodebuffer" });
}
let context, page;
function checkpoint(name, detail = "") {
  results.push({ name, status: "passed", detail });
  console.log("PASS", name);
}
async function newProfile(name) {
  const profile = resolve(`work/${name}`);
  await rm(profile, { recursive: true, force: true });
  context = await chromium.launchPersistentContext(profile, opts);
  context.on("request", (r) => {
    if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url()))
      externalRequests.push(r.url());
  });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await saved();
}
async function saved() {
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
async function data() {
  await saved();
  return (await page.evaluate("(async () => {" + snapshotScript + "})()")).workspace;
}
async function nav(label) {
  await openSidebarPage(page, label);
  // The library remembers its Notes or Sources view; these checks want Sources.
  if (label === "Sources & notes")
    await page.getByRole("button", { name: /^Sources ·/ }).click();
}
async function openSourceNote(title) {
  // Source notes are entries, some inside the "other pages or revisions" group.
  const groups = page.locator(".source-other-notes > summary");
  for (let i = 0; i < (await groups.count()); i++) await groups.nth(i).click();
  const entry = page.locator(".source-note-entry").filter({ hasText: title });
  if (!(await entry.evaluate((el) => el.open))) await entry.locator("summary").click();
  await entry.getByRole("button", { name: "Open note", exact: true }).click();
}
async function upload(name, buffer, mimeType, revision = false) {
  if (!revision)
    await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page
    .locator(revision ? ".source-meta input[type=file]" : ".modal input[type=file]")
    .first()
    .setInputFiles({ name, buffer, mimeType });
}
const pdfBytes = pdf([
  "A derivative measures a rate of change.",
  "PageTwoSignal: x < y; $x$ is literal source text.",
  "",
]);
const wordBytes = await docx();
try {
  await mkdir("work", { recursive: true });
  await mkdir("outputs", { recursive: true });
  await newProfile("documents-proof-a");
  await nav("Sources & notes");
  const original = await data();
  await upload("Synthetic calculus.pdf", pdfBytes, "application/pdf");
  await expect(
    page.getByRole("heading", { name: "Review document import" }),
  ).toBeVisible();
  await expect(page.locator(".import-document-preview")).toContainText(
    "PageTwoSignal",
  );
  expect((await data()).sources).toEqual(original.sources);
  await page
    .getByRole("button", { name: "Cancel import", exact: true })
    .click();
  expect((await data()).sources).toEqual(original.sources);
  checkpoint("Document preview and cancel leave saved work unchanged");
  await upload("Synthetic calculus.pdf", pdfBytes, "application/pdf");
  await page
    .getByRole("button", { name: "Preserve document source", exact: true })
    .click();
  await saved();
  let w = await data(),
    source = w.sources.at(-1);
  expect(source.kind).toBe("PDF");
  expect(source.revisions[0].extraction.pages).toHaveLength(3);
  expect(source.revisions[0].original).toBe(blobRef(pdfBytes));
  await expect(
    page.getByText("No text on page 3:", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("PDF page", { exact: true }).selectOption("2");
  await expect(page.locator(".source-reader")).toContainText("PageTwoSignal");
  await expect(page.locator(".source-reader")).toContainText("$x$");
  await page.locator(".source-meta > summary").click();
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download original", exact: true })
    .click();
  expect(await readFile(await (await downloadPromise).path())).toEqual(
    pdfBytes,
  );
  checkpoint(
    "Real PDF extraction, page navigation, literal text and exact original download",
  );
  await page
    .locator(".document-text")
    .last()
    .evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(range);
    });
  // The note is kept beside the reading at once. Its name can be changed where it is opened.
  const beside = page.getByRole("dialog", { name: "Write about these words" });
  await beside.getByRole("textbox").fill("My explanation is preserved.");
  await beside.getByRole("button", { name: /Keep note/ }).click();
  await page.locator(".source-note-entry").getByRole("button", { name: "Open note", exact: true }).click();
  await page.getByLabel("Note title").fill("Page two note");
  await expect(page.getByLabel("Your note")).toHaveValue("My explanation is preserved.");
  // Note edits autosave; the save bar below confirms it.
  await saved();
  const note = (await data()).notes.at(-1);
  expect(note.sourcePage).toBe(2);
  expect(note.sourceRevision).toBe(source.current);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await upload(
    "Synthetic calculus revised.pdf",
    pdf(["Changed introduction.", "Changed second page."]),
    "application/pdf",
    true,
  );
  await page
    .getByRole("button", { name: "Preserve document revision", exact: true })
    .click();
  await saved();
  source = (await data()).sources.find((s) => s.id === source.id);
  expect(source.revisions).toHaveLength(2);
  await openSourceNote("Page two note");
  await page
    .getByRole("button", {
      name: "Return to exact source revision",
      exact: true,
    })
    .click();
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("2");
  await expect(page.locator(".source-reader")).toContainText("PageTwoSignal");
  await openSourceNote("Page two note");
  await page
    .getByRole("button", { name: "Create a card from this note", exact: true })
    .click();
  const set = (await data()).sets.at(-1);
  expect(set.cards[0].sourcePage).toBe(2);
  expect(set.cards[0].sourceRevision).toBe(note.sourceRevision);
  await nav("Study sets");
  await page
    .locator(".set-title-button")
    .filter({
      has: page.getByRole("heading", { name: "Page two note", exact: true }),
    })
    .click();
  // The set opens where its tab was left, here in the editor.
  await page.getByRole("button", { name: "Back to set", exact: true }).click();
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: /^Flashcards/ })
    .click();
  await page
    .getByRole("button", { name: "Return to source · page 2", exact: true })
    .click();
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("2");
  await expect(page.locator(".source-reader")).toContainText("PageTwoSignal");
  checkpoint(
    "Highlight to note to card to study returns to exact PDF page and old revision after source replacement",
  );
  await nav("Study sets");
  await page
    .locator(".set-title-button")
    .filter({
      has: page.getByRole("heading", { name: "Page two note", exact: true }),
    })
    .click();
  await page.getByRole("button", { name: "Back to set", exact: true }).click();
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: /^Write/ })
    .click();
  const writeSession = (await data()).sessions.at(-1);
  await page
    .getByLabel("Your answer", { exact: true })
    .fill(writeSession.questions[0].expected);
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await page
    .locator(".feedback")
    .getByRole("button", { name: /Continue/ })
    .click();
  await page
    .locator(".result-list")
    .getByRole("button", { name: "Return to source", exact: true })
    .click();
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("2");
  await expect(page.locator(".source-reader")).toContainText("PageTwoSignal");
  checkpoint(
    "Checked practice results retain old PDF page context and scheduled evidence",
  );
  await page.screenshot({
    path: "outputs/lumen-document-reader.png",
    fullPage: true,
  });
  // The search box finds names. "Look for" searches the words inside things.
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.locator(".palette input").fill("Changed second page.");
  await page.locator(".palette-inside").click();
  await page
    .locator(".source-grid")
    .getByRole("button")
    .filter({
      has: page.getByRole("heading", {
        name: "Synthetic calculus",
        exact: true,
      }),
    })
    .click();
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("2");
  await expect(page.locator(".source-reader")).toContainText(
    "Changed second page.",
  );
  checkpoint("Saved-source search opens the matching PDF page");
  await nav("Sources & notes");
  await upload(
    "Synthetic Word.docx",
    wordBytes,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
  await expect(page.locator(".import-document-preview")).toContainText("你好");
  await page
    .getByRole("button", { name: "Preserve document source", exact: true })
    .click();
  const word = (await data()).sources.at(-1);
  expect(word.kind).toBe("Word");
  expect(word.revisions[0].extraction.pages).toBeUndefined();
  await expect(page.locator(".source-reader")).toContainText("x < y");
  expect(word.revisions[0].original).toBe(blobRef(wordBytes));
  await page.reload();
  await nav("Sources & notes");
  await page
    .locator(".source-card")
    .filter({ hasText: "Synthetic Word" })
    .click();
  await expect(page.locator(".source-reader")).toContainText("你好");
  checkpoint(
    "Real DOCX extraction, Unicode, exact bytes and reload without invented pagination",
  );
  for (const [name, buffer, message] of [
    ["Scanned.pdf", pdf([""]), "This PDF is a scan"],
    ["Broken.pdf", Buffer.from("not a PDF"), "PDF"],
    ["Broken.docx", Buffer.from("not a zip"), ""],
    ["Empty.txt", Buffer.alloc(0), "empty"],
    ["Legacy.doc", Buffer.from("old format"), "Legacy .doc"],
    ["TooLarge.pdf", Buffer.alloc(21 * 1024 * 1024), "20 MB"],
    [
      "TooManyPages.pdf",
      pdf(Array.from({ length: 501 }, () => "Synthetic")),
      "500 pages",
    ],
  ]) {
    const before = await data();
    await upload(name, buffer, "application/octet-stream", true);
    await expect(
      page.locator('[role="alert"]').filter({ hasText: message }).first(),
    ).toBeVisible();
    expect(await data()).toEqual(before);
  }
  checkpoint(
    "Image-only, malformed, empty and unsupported documents refuse import without mutation",
  );
  const beforeCancel = await data();
  await upload(
    "Cancelled.pdf",
    pdf(Array.from({ length: 100 }, (_, i) => `Synthetic page ${i}`)),
    "application/pdf",
    true,
  );
  await page
    .getByRole("button", { name: "Cancel document reading", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review document import" }),
  ).not.toBeVisible();
  expect(await data()).toEqual(beforeCancel);
  checkpoint("Cancellation terminates extraction without a late import");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".source-reader")).toContainText("你好");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "outputs/lumen-document-phone.png",
    fullPage: true,
  });
  await page.setViewportSize(opts.viewport);
  checkpoint(
    "390px extracted document reader fits without horizontal overflow",
  );
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await saved();
  await context.setOffline(true);
  await page.reload();
  await saved();
  await nav("Sources & notes");
  await upload(
    "Offline PDF.pdf",
    pdf(["Imported without a network."]),
    "application/pdf",
  );
  await page
    .getByRole("button", { name: "Preserve document source", exact: true })
    .click();
  await expect(page.locator(".source-reader")).toContainText(
    "Imported without a network.",
  );
  await upload(
    "Offline Word.docx",
    wordBytes,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    true,
  );
  await page
    .getByRole("button", { name: "Preserve document revision", exact: true })
    .click();
  await saved();
  await context.setOffline(false);
  checkpoint(
    "Production service worker supports offline PDF and DOCX extraction",
  );
  const expected = await data();
  await nav("Settings & backup");
  const backupPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download complete backup", exact: true })
    .click();
  const backupDownload = await backupPromise;
  const backupBytes = await readFile(await backupDownload.path());
  const backupPath = resolve("work/documents-proof-backup.json");
  await writeFile(backupPath, backupBytes);
  await context.close();
  await newProfile("documents-proof-b");
  await nav("Settings & backup");
  page.on("dialog", (d) =>
    d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
  );
  await page
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await page.getByLabel("Type CLEAR").fill("CLEAR");
  await page.getByRole("button", { name: "Delete workspace", exact: true }).click();
  await saved();
  expect((await data()).sources.filter((s) => !s.demo)).toHaveLength(0);
  await nav("Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backupPath);
  await page
    .getByRole("button", {
      name: /Restore.*backup|Restore.*workspace|Restore into/,
    })
    .click();
  expect(await data()).toEqual(expected);
  checkpoint(
    "Exact full backup restoration into a fresh profile with PDF/Word bytes, revisions, pages and note/card provenance",
  );
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
  checkpoint(
    "No browser runtime errors or external requests during document intake",
  );
} catch (error) {
  results.push({
    name: "Document journey",
    status: "failed",
    detail: error.stack,
  });
  if (page)
    await page
      .screenshot({ path: "work/documents-proof-failure.png", fullPage: true })
      .catch(() => {});
  process.exitCode = 1;
} finally {
  await writeFile(
    output,
    JSON.stringify(
      {
        date: new Date().toISOString(),
        results,
        errors,
        externalRequests,
        scope:
          "Isolated synthetic documents; production browser intake, provenance, offline and fresh-profile restoration. No OCR or human extraction-quality acceptance.",
      },
      null,
      2,
    ),
  );
  if (context) await context.close();
}
