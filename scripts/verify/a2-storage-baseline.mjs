// A2 baseline: what the single-object IndexedDB design costs as a library grows.
// For each fixture: install, cold load, heap, small-edit save, full backup export,
// and restore into a truly fresh profile. Synthetic data only.
// Usage: node scripts/verify/a2-storage-baseline.mjs <out.json> <fixture.json>...
// Expects a production build served on LUMEN_URL (default http://127.0.0.1:5182/).
import { chromium } from "playwright";
import { writeFile, stat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { openSidebarPage } from "./sidebar-nav.mjs";

const [out, ...fixtures] = process.argv.slice(2);
const base = process.env.LUMEN_URL || "http://127.0.0.1:5182/";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const LONG = 300000;

async function profile() {
  const dir = await mkdtemp(join(tmpdir(), "lumen-a2-"));
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    executablePath: chrome,
    acceptDownloads: true,
    viewport: { width: 1280, height: 900 },
  });
  await ctx.addInitScript(() => {
    // Time each readwrite transaction that writes workspace records: puts and time to commit.
    window.__saves = [];
    const seen = new WeakMap();
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const tx = this.transaction;
      let rec = seen.get(tx);
      if (!rec) {
        rec = { start: performance.now(), puts: 0, stores: {} };
        seen.set(tx, rec);
        tx.addEventListener("complete", () => {
          rec.commitMs = performance.now() - rec.start;
          window.__saves.push(rec);
        });
        tx.addEventListener("abort", () => {
          rec.error = String(tx.error);
          window.__saves.push(rec);
        });
      }
      rec.puts++;
      rec.stores[this.name] = (rec.stores[this.name] || 0) + 1;
      return put.call(this, value, key);
    };
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.on("dialog", (d) => d.accept());
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
  return { dir, ctx, page, errors };
}
const close = async ({ ctx, dir }) => {
  await ctx.close();
  await rm(dir, { recursive: true, force: true });
};
const saved = (p, timeout = LONG) =>
  p.locator(".save-bar").getByText("Saved on this device").waitFor({ timeout });
const nav = (p, name) => openSidebarPage(p, name);
const heapMB = async (p) => {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  await cdp.detach();
  return +(usedSize / 1048576).toFixed(1);
};
const usageMB = (p) =>
  p.evaluate(async () => {
    const e = await navigator.storage.estimate();
    return +(e.usage / 1048576).toFixed(1);
  });
const ms = (t) => Math.round(performance.now() - t);

async function measure(fixture) {
  const r = {
    fixture,
    fixtureMB: +((await stat(fixture)).size / 1048576).toFixed(1),
  };
  const a = await profile();
  const p = a.page;
  try {
    // Fixtures are copied into dist/__a2/ and served statically by the preview server;
    // routing a 100+ MB body through the automation protocol is not representative.
    p.on("crash", () => (r.crashedAt = r.stage));
    r.stage = "open";
    // Seed v1 storage from a static page, before the app ever opens this profile,
    // so the first app load exercises the real upgrade path.
    await p.goto(base + "__a2/blank.html");
    let t = performance.now();
    r.stage = "install";
    r.install = await p.evaluate(
      async (url) => {
        const data = (await (await fetch(url)).json()).workspace;
        const db = await new Promise((ok, no) => {
          const q = indexedDB.open("lumen-learning", 1);
          q.onupgradeneeded = () => q.result.createObjectStore("workspace");
          q.onsuccess = () => ok(q.result);
          q.onerror = () => no(q.error);
        });
        return new Promise((ok) => {
          const tx = db.transaction("workspace", "readwrite");
          tx.objectStore("workspace").put(data, "data");
          tx.objectStore("workspace").put(1000, "generation");
          tx.oncomplete = () => (db.close(), ok("ok"));
          tx.onabort = () => (db.close(), ok("aborted: " + tx.error));
        });
      },
      "/__a2/" + basename(fixture),
    );
    r.installMs = ms(t);
    r.stage = "first load";
    t = performance.now();
    await p.goto(base);
    await saved(p);
    r.firstLoadMs = ms(t);
    r.storage = await p.evaluate(
      () =>
        new Promise((ok) => {
          const o = indexedDB.open("lumen-learning-v2");
          o.onsuccess = () => {
            const d = o.result;
            if (!d.objectStoreNames.contains("blobs")) return ok({ v2: false });
            const tx = d.transaction(["blobs", "meta"]);
            const c = tx.objectStore("blobs").count();
            const m = tx.objectStore("meta").get("migration");
            tx.oncomplete = () =>
              ok({ v2: true, blobs: c.result, migration: m.result });
          };
          o.onerror = () => ok({ v2: false });
        }),
    );
    r.stage = "cold load";
    t = performance.now();
    await p.reload();
    await saved(p);
    r.coldLoadMs = ms(t);
    r.heapAfterLoadMB = await heapMB(p);
    r.storageUsageMB = await usageMB(p);
    r.stage = "images";
    await nav(p, "Study sets");
    await p
      .locator(".set-title-button")
      .filter({
        has: p.getByRole("heading", { name: "Synthetic set 1", exact: true }),
      })
      .click();
    await p.waitForTimeout(1500);
    r.imagesShown = await p.evaluate(() => {
      const imgs = [...document.querySelectorAll("img.card-image")];
      return Promise.all(
        imgs.map((i) =>
          fetch(i.src)
            .then((r) => r.blob())
            .then((b) => b.size),
        ),
      ).then((sizes) => ({
        count: imgs.length,
        blobSrc: imgs.filter((i) => i.src.startsWith("blob:")).length,
        bytesEach: [...new Set(sizes)],
      }));
    });
    r.stage = "small edit";
    // Small edit: the theme toggle mutates one preference and saves the whole workspace.
    await p.evaluate(() => (window.__saves = []));
    for (let i = 0; i < 3; i++) {
      await p.getByRole("button", { name: "Toggle theme" }).click();
      await saved(p);
      await p.waitForTimeout(300);
    }
    r.smallEditSaves = await p.evaluate(() =>
      window.__saves
        .filter((s) => s.stores.meta)
        .map((s) => ({
          puts: s.puts,
          stores: s.stores,
          commitMs: s.commitMs && Math.round(s.commitMs),
          error: s.error,
        })),
    );
    r.stage = "export";
    // Full backup export through the real button.
    await nav(p, "Settings & backup");
    t = performance.now();
    const exported = join(
      a.dir,
      "..",
      `lumen-a2-export-${Date.now()}.lumen.zip`,
    );
    try {
      const dl = p.waitForEvent("download", { timeout: LONG });
      await p.getByRole("button", { name: "Download complete backup" }).click();
      await (await dl).saveAs(exported);
      r.exportMs = ms(t);
      r.exportMB = +((await stat(exported)).size / 1048576).toFixed(1);
    } catch (e) {
      r.exportError = String(e).slice(0, 300);
    }
    r.heapAfterExportMB = await heapMB(p);
    r.pageErrorsA = a.errors;
    await close(a);
    if (!r.exportError) {
      // Restore into a fresh profile: clear its demo, open the file, validate, commit.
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
        r.stage = "restore validate";
        t = performance.now();
        await q.locator("input[type=file]").first().setInputFiles(exported);
        const restore = q.getByRole("button", {
          name: "Restore validated backup",
          exact: true,
        });
        await restore.waitFor({ timeout: LONG });
        r.restoreValidateMs = ms(t);
        r.stage = "restore commit";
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
        r.restoredSources = await q.evaluate(
          () =>
            new Promise((ok) => {
              const o = indexedDB.open("lumen-learning-v2");
              o.onsuccess = () => {
                const tx = o.result.transaction(["objects", "blobs"]);
                const k = tx.objectStore("objects").getAllKeys();
                const b = tx.objectStore("blobs").count();
                tx.oncomplete = () =>
                  ok({
                    sources: k.result.filter((x) => x.startsWith("source:"))
                      .length,
                    blobs: b.result,
                  });
              };
            }),
        );
        r.heapAfterRestoreMB = await heapMB(q);
      } catch (e) {
        r.restoreFailedAt = r.stage;
        r.restoreError = String(e).slice(0, 300);
        await q.screenshot({
          path: `work/a2/restore-failure-${Date.now()}.png`,
        });
      }
      r.pageErrorsB = b.errors;
      await close(b);
    }
    await rm(exported, { force: true });
  } catch (e) {
    r.failedAt = r.stage;
    r.error = String(e).slice(0, 300);
    await p
      .screenshot({ path: `work/a2/failure-${Date.now()}.png` })
      .catch(() => {});
    await close(a).catch(() => {});
  }
  console.log(JSON.stringify(r));
  return r;
}

const results = [];
for (const f of fixtures) results.push(await measure(f));
const record = {
  date: new Date().toISOString(),
  base,
  browser: "headless Chrome, fresh persistent profile per step",
  results,
};
if (out) await writeFile(out, JSON.stringify(record, null, 2) + "\n");
