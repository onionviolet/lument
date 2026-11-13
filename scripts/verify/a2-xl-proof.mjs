// G3 at about 1 GB: a v2 library with 200 extra 5 MB PDF originals exports to a
// .lumen.zip and restores into a fresh profile. Synthetic data only.
// Usage: node scripts/verify/a2-xl-proof.mjs <media-S.json served under /__a2/> <out.json>
// Expects the production build plus dist/__a2/ fixtures on LUMEN_URL (default :5182).
import { chromium } from "playwright";
import { writeFile, stat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { openSidebarPage } from "./sidebar-nav.mjs";

const [fixture = "work/a2/media-S.json", out] = process.argv.slice(2);
const base = process.env.LUMEN_URL || "http://127.0.0.1:5182/";
const LONG = 900000;
const PDFS = 200,
  SIZE = 5 * 1024 * 1024;
const ms = (t) => Math.round(performance.now() - t);
async function profile() {
  const dir = await mkdtemp(join(tmpdir(), "lumen-xl-"));
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    executablePath:
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    acceptDownloads: true,
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.on("dialog", (d) => d.accept());
  return { dir, ctx, page };
}
const saved = (p) =>
  p
    .locator(".save-bar")
    .getByText("Saved on this device")
    .waitFor({ timeout: LONG });
const nav = (p, name) => openSidebarPage(p, name);
const heapMB = async (p) => {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  return +(usedSize / 1048576).toFixed(1);
};
const v2Counts = (p) =>
  p.evaluate(
    () =>
      new Promise((ok) => {
        const o = indexedDB.open("lumen-learning-v2");
        o.onsuccess = () => {
          const tx = o.result.transaction(["objects", "blobs"]);
          const k = tx.objectStore("objects").getAllKeys();
          const b = tx.objectStore("blobs").count();
          tx.oncomplete = () =>
            ok({
              sources: k.result.filter((x) => x.startsWith("source:")).length,
              blobs: b.result,
            });
        };
      }),
  );
const r = {
  date: new Date().toISOString(),
  base,
  pdfs: PDFS,
  pdfMB: SIZE / 1048576,
};
const a = await profile();
let exported;
try {
  const p = a.page;
  // v1 seed, then let the app migrate it.
  await p.goto(base + "__a2/blank.html");
  await p.evaluate(
    async (url) => {
      const data = (await (await fetch(url)).json()).workspace;
      const db = await new Promise((ok) => {
        const q = indexedDB.open("lumen-learning", 1);
        q.onupgradeneeded = () => q.result.createObjectStore("workspace");
        q.onsuccess = () => ok(q.result);
      });
      await new Promise((ok) => {
        const tx = db.transaction("workspace", "readwrite");
        tx.objectStore("workspace").put(data, "data");
        tx.objectStore("workspace").put(1, "generation");
        tx.oncomplete = ok;
      });
      db.close();
    },
    "/__a2/" + basename(fixture),
  );
  await p.goto(base);
  await saved(p);
  await p.close();
  // Add the large originals straight into v2 using the documented layout, from a page
  // where the app is not running.
  const seed = await a.ctx.newPage();
  await seed.goto(base + "__a2/blank.html");
  let t = performance.now();
  await seed.evaluate(
    async ({ PDFS, SIZE }) => {
      const db = await new Promise((ok) => {
        const q = indexedDB.open("lumen-learning-v2");
        q.onsuccess = () => ok(q.result);
      });
      const get = (store, key) =>
        new Promise((ok) => {
          const g = db.transaction(store).objectStore(store).get(key);
          g.onsuccess = () => ok(g.result);
        });
      const order = await get("meta", "order:sources");
      const generation = await get("meta", "generation");
      for (let d = 0; d < PDFS; d++) {
        const bytes = new Uint8Array(SIZE);
        for (let i = 0; i < SIZE; i += 65536)
          crypto.getRandomValues(bytes.subarray(i, i + 65536));
        const hash = [
          ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        ]
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        const id = "xl-source-" + d;
        const revision = {
          id: "xl-rev-" + d,
          text: `Synthetic XL document ${d}`,
          original: "lumen-blob:" + hash,
          name: `xl-${d}.pdf`,
          modified: 1,
          created: 1,
        };
        await new Promise((ok, no) => {
          const tx = db.transaction(["blobs", "objects"], "readwrite");
          tx.objectStore("blobs").put(
            {
              blob: new Blob([bytes], { type: "application/pdf" }),
              type: "application/pdf",
              size: SIZE,
            },
            hash,
          );
          tx.objectStore("objects").put(
            {
              id,
              title: `XL PDF ${d}`,
              location: "",
              author: "",
              kind: "PDF",
              revisions: [revision],
              current: revision.id,
              missing: false,
            },
            "source:" + id,
          );
          tx.oncomplete = ok;
          tx.onerror = () => no(tx.error);
        });
        order.push(id);
      }
      await new Promise((ok) => {
        const tx = db.transaction("meta", "readwrite");
        tx.objectStore("meta").put(order, "order:sources");
        tx.objectStore("meta").put(generation + 1, "generation");
        tx.oncomplete = ok;
      });
      db.close();
    },
    { PDFS, SIZE },
  );
  r.seedMs = ms(t);
  const q = await a.ctx.newPage();
  q.on("dialog", (d) => d.accept());
  await seed.close();
  t = performance.now();
  await q.goto(base);
  await saved(q);
  r.loadMs = ms(t);
  r.heapAfterLoadMB = await heapMB(q);
  r.before = await v2Counts(q);
  await nav(q, "Settings & backup");
  t = performance.now();
  const dl = q.waitForEvent("download", { timeout: LONG });
  await q.getByRole("button", { name: "Download complete backup" }).click();
  exported = join(tmpdir(), `lumen-xl-${Date.now()}.lumen.zip`);
  await (await dl).saveAs(exported);
  r.exportMs = ms(t);
  r.exportMB = +((await stat(exported)).size / 1048576).toFixed(1);
  r.heapAfterExportMB = await heapMB(q);
} catch (e) {
  r.error = String(e).slice(0, 400);
}
await a.ctx.close();
await rm(a.dir, { recursive: true, force: true });
if (exported && !r.error) {
  const b = await profile();
  const q = b.page;
  try {
    await q.goto(base);
    await saved(q);
    await nav(q, "Settings & backup");
    await q
      .getByRole("button", { name: "Clear local data", exact: true })
      .click();
    await saved(q);
    await nav(q, "Settings & backup");
    let t = performance.now();
    await q.locator("input[type=file]").first().setInputFiles(exported);
    const restore = q.getByRole("button", {
      name: "Restore validated backup",
      exact: true,
    });
    await restore.waitFor({ timeout: LONG });
    r.restoreValidateMs = ms(t);
    t = performance.now();
    await restore.click();
    await restore.waitFor({ state: "detached", timeout: LONG });
    await q
      .locator(".save-bar")
      .getByText("Saving")
      .waitFor({ timeout: 5000 })
      .catch(() => {});
    await saved(q);
    r.restoreCommitMs = ms(t);
    r.after = await v2Counts(q);
    r.heapAfterRestoreMB = await heapMB(q);
    r.usageMB = await q.evaluate(
      async () =>
        +((await navigator.storage.estimate()).usage / 1048576).toFixed(1),
    );
  } catch (e) {
    r.restoreError = String(e).slice(0, 400);
    await q
      .screenshot({ path: "work/a2/xl-restore-failure.png" })
      .catch(() => {});
  }
  await b.ctx.close();
  await rm(b.dir, { recursive: true, force: true });
}
if (exported) await rm(exported, { force: true });
console.log(JSON.stringify(r));
if (out) await writeFile(out, JSON.stringify(r, null, 2) + "\n");
